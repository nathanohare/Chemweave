// Turning drawn structures into MDL molfiles for the chemistry engine (RDKit), and reading
// molfiles back (for pasted SMILES). Abbreviation labels are expanded into real atoms so
// formula, mass and stereo come out right; "R"-type labels become dummy atoms.

import { crosses, turnAbout } from '../geom';
import { titleCut } from '../io/sd-text';
import { labelIsotopeAtom, labelMarksGoTo } from './label-own-marks';
import { attachCode } from './attach-codes';
import { Doc, isOxideBond, oxideStart, isMetalAtom, isWedge, joinValence, labelChargeOnRing, otherIsMetal, outsideValence, PARTIAL, radicalElectrons, usedStereoGroups, type Atom, type Bond, type EnhancedStereo, type Shape } from '../model';
import { metalCarbonyl } from './hapto';
import { haptoKekule, lineLigands, metalLigandAtoms, saysOwnCharge } from './hapto-kekule';
import { oniumSite, GROUP_13, SYMBOLS, elementNumber, hasImplicitH, hypervalentAnionMax, implicitHydrogens, statedH, isMetal, metalAfterRing, maxValence, negativeChargeSite, negativeChargeSites, tablePosition, valenceOfBonds } from './elements';
import { laterJoinValence, chargedMetal, metalEnds } from './later-joins';
import { drawnCisRing } from './stereo-ring';
import { CARBONYL_LIGAND, NICKNAMES, atomLabelGraph, chargedDiatomic, isCarbonylLabel, groupBeyondText, isGenericLabel, isOwnName, kekulize, readingBonds, unreadIon, labelGraph, labelJoinAt, laterAtom, readAsWritten, joinedFromFarEnd, MiniGraph, oxoanionOxygens, wholeNitrate, startsWithOxide } from './labels';
import { arrowStart, unsaidWedges } from './label-sides';
import { hasStereoMarks, writeLabelStereo, type LabelAtoms } from './label-stereo';
import { markAt, withoutAcceptors, type Held, type HeldAt } from './held-ligand';
import { donorStereo, onContactsOnly, PYRAMIDAL, stereoAnchor, stereoSense, wedgeEnd } from './stereo';
import { aromaticAsSingle, kekuleDoubles } from './aromatic';
import { ringsThroughBond } from './rings-through-bond';
import { flatStandIn, puckeredSixRing, hydrogensOfGroups, hydrogensReadBy } from './ring-views';
import { IN_LINE_SINE, cisTrans3d, type V3 } from './perspective';
import { spaceOf } from './atom-place';
import { abbreviatedCation, contactAtom, loneIon, loneIonAsFiled, readSpecies, takesContact, type Species } from './species';
import { labelBridge, laterCentre, type LabelBridge } from './diatomic-bridge';
import { carboxylateEnds, ordinaryBridge } from './bridge-net';
import { bridgingPairs, pairsWanted, givenPairs, ionOnMetal, oxyanionOnMetal, labelGivesPair, labelOnMetal, metalZ } from './given-pairs';
import { chiralPrefs, flagOwners, flagsByAtom, type ChiralFlag } from './chiral-flag';
import type { Vec } from '../geom';
import { expandNumbered, unitOf, groupsRound, visibleRepeatGroups, speciesDrawnOut, type MadeFor, type RepeatExpansion, type RepeatGroup, type TypedAtoms, withoutIons, withoutStrays } from './polymer';
import { cleanUp } from './cleanup';
import { maxOf } from '../io/min-max';
import { fitsV2000, molCoord, molProgramLine, v30Lines } from './molfile-header';
import { labelHydrogens, labelWithoutCharge, ruleHydrogens, unboxedHydride } from './hydrogen-count';

export { molProgramLine };

export interface MolExport {
  molblock: string;
  /** Molfile atom index (0-based) → drawn atom id, or −1 for atoms expanded from a label. */
  map: number[];
  /**
   * Drawn bond id → the molfile atoms (0-based) its ends were written on, a1's and then a2's: for a
   * bond to a label, the label's atom it meets (BeginAttach, EndAttach), not always the first. A bond
   * the molfile leaves out (a dative or ionic bond, for the engine; one to a multicentre point) is not here.
   */
  bondAt: Map<number, [number, number]>;
  /** The drawn atom each molfile atom (0-based) belongs to, every atom of a label with the one the label is on; −1 for a text box's. */
  owners: number[];
  /** The atoms (0-based) each text box given (`species`) was written as, with where it is in the drawing. */
  typed?: TypedAtoms[];
  /** Labels that could not be interpreted (shown as warnings). */
  unknownLabels: string[];
  /** Molfile atoms that belong to multi-atom labels (positions made up, so no stereo label for them), but for the atom a wedged or doubly bonded label between two bonds is on. */
  inLabel: number[];
  /**
   * Molfile atoms that stand for undefined groups (R, Ar, labels that can't be read), each with
   * the label it comes from: groups with the same label are taken to be the same group.
   */
  generic: [number, string][];
  /** Abbreviations written out as atoms, as superatom S-groups (only with `files`). */
  sgroups: MSgroup[];
  /** Why a V2000 molfile was asked for but V3000 written (only with `files`). */
  v3000Because?: string;
  /** Hapto and variable attachment points left out, with `files` and `multicentres` false. */
  multicentreLeft?: number;
  /** Quadruple bonds written as single bonds: neither V2000 nor V3000 has a quadruple bond type. */
  quadrupleAsSingle?: number;
  /** Ionic and partial bonds left out, by kind: a molfile has no bond type for them. */
  ionicLeft?: number;
  partialLeft?: number;
  /** Those partial bonds, by their atoms in the molfile (0-based), for a format that has them (CML's partial01). */
  partials?: [number, number][];
  /** Wedges written as plain bonds: from a label that doesn't say which side its groups are on, CMe(OH) between two bonds (unsaidWedges), or CHMe with its bonds in a straight line. */
  wedgesUnsaid?: number;
  /** A metal's partial bonds to atoms bonded to one another, written as one hapto bond from them (partialContacts). */
  partialAsHapto?: number;
  /** Coordination (dative) bonds kept in the file as MDL's bond type 9, which some programs refuse to read (only with `files`). */
  dativeKept?: number;
  /** Hapto and variable attachment bonds kept in the file, MDL's bond type 9 with its end atoms (ENDPTS), which some programs refuse to read (only with `files`). */
  haptoKept?: number;
  /** The name was longer than the file's title line holds, so the title line has the first 80 characters of it (savedMolfile). */
  titleCut?: boolean;
  /**
   * With drawnOutMolfile: a numbered repeat group could not be drawn out (a count too large, or no
   * one way to repeat it), so the molfile has one unit of it: not the compound drawn.
   */
  repeatLeft?: boolean;
  /** With `stereo`: the drawn P, S, As, Se, Sb and Te atoms that give their lone pair to one metal or boron. */
  donors?: Donors;
  /** A repeat group of it is labeled n: the molfile has one unit of a polymer (drawnOutMolfile). */
  polymer?: boolean;
  /**
   * With savedMolfile: numbered repeat groups held in a group drawn out that could not be drawn out
   * themselves (too large), so they are written as one unit, without their brackets and number
   * (repeatsToWrite); said with the save. Outside review of #1285.
   */
  repeatsDropped?: number;
  /** With savedMolfile: numbered repeat groups inside one another, drawn out in full without their brackets and numbers; said with the save. */
  repeatsDrawnOut?: number;
  /** With savedMolfile: a polymer's repeat units (n) in a group drawn out, written without their brackets and label; said with the save. */
  unitLabelsDropped?: number;
  /**
   * With drawingMolfileToKeep: the net charge left where ions typed as text don't balance the
   * structures. They are written once each, as drawn, and this is said with the save.
   */
  chargeLeft?: number;
}

export interface MolfileOptions {
  /** Only work out the η-bonded ligands' bonds and anions, hand them over and stop there: nothing is written (hapticReading). */
  onHaptic?: (r: HapticReading) => void;
  /** Write the atoms in the order given, hydrogen atoms where they are (not moved last), so an SD record's atom numbers stay valid. */
  keepOrder?: boolean;
  /** Each structure's chiral flag, worked out once for a file of many records (chiral-flag.ts flagOwners; review F1c-R12). */
  flagOwners?: Map<number, Shape>;
  /**
   * For working out R/S and E/Z: R groups, attachment points and labels that can't be read
   * become a very heavy stand-in atom (see stereoTags for how it is ranked), and
   * positions are measured from the first atom so a structure that only moved gives the same
   * molfile.
   */
  stereo?: boolean;
  /** With `stereo`: a donor's R or S is the free ligand's, its metal not counted (donorStereo says which when not given); an atom's id: only of those on that metal or boron. */
  freeDonors?: boolean | number;
  /**
   * Text boxes read as chemistry (BF4−, DMAP) counted with the atoms: each one's molecules
   * placed round its point, as separate molecules (map −1).
   */
  species?: { graph: MiniGraph; x: number; y: number; text?: string; drawn?: MiniGraph; from?: Vec; made?: MadeFor }[];
  /**
   * Where the metals stood that these atoms were taken without, for a drawing that no longer has them (a copy of a selection: readAsIn). A drawing
   * that still has them needs none: it is looked at here.
   */
  held?: Held;
  /** Write atom-atom map numbers (Atom.mapNo) in the mmm column, for mapped reaction SMILES and RXN files. */
  maps?: boolean;
  /**
   * Keep a label that can't be read as chemistry (Xyz, Ar′) as the atom's alias (an A line, or
   * the atom's type in V3000), as other programs show it; for files, not for the chemistry engine.
   */
  aliases?: boolean;
  /** Write a V3000 molfile (otherwise V2000). */
  v3000?: boolean;
  /**
   * With `files`: number the and/or group made from a Rac or Rel chiral flag across the whole
   * drawing, as the engine's molfile always does, rather than from 1 in this molfile: for each
   * species of an RXN file, which this program reads back as numbered across the reaction, so two
   * species with a Rac flag each stay two racemates.
   */
  groupsAcross?: boolean;
  /**
   * The drawing the and/or groups are numbered across (`groupsAcross`, the engine's molfile) when
   * `doc` is a copy of one of its structures (expandNumbered's, which holds that structure alone):
   * the groups drawn elsewhere in the drawing and its other flagged structures are counted from it,
   * so a flag group in the copy never takes a number another structure has. Defaults to `doc`.
   */
  drawing?: Doc;
  /**
   * With `files`: write hapto and variable attachment bonds as V3000 multicentre bonds (the
   * default). False for a format that has none: they are left out, counted in `multicentreLeft`,
   * and a hapto complex is written in the engine's ionic form (Cp⁻ Fe²⁺ Cp⁻), whole without them.
   */
  multicentres?: boolean;
  /**
   * Write the drawn enhanced stereo (abs, and, or groups) for the chemistry engine too, as V3000
   * collections, so a SMILES made from it keeps them as CXSMILES (`files` always writes them).
   */
  enhanced?: boolean;
  /**
   * Keep drawn dative bonds as coordination bonds (type 9), as `files` does, in the engine's molfile: for a
   * 3-D model, whose ligands would otherwise be separate molecules, away from their metal.
   */
  coordination?: boolean;
  /** Write each attachment point's kind as its "*" atom's isotope (src/chem/attach-codes.ts), for Hammett's reference position. */
  attachKinds?: boolean;
  /**
   * For telling structures apart by their SMILES: each generic atom (R1, R2, Ar, a label that
   * can't be read) is written with an isotope numbering its label, so R1 and R2 give different
   * SMILES ([1*], [2*]) rather than the same "*". The map is shared by every structure compared,
   * so the same label gets the same number in each; new labels are added to it.
   */
  genericKeys?: Map<string, number>;
  /**
   * For a file other programs open (Save As MOL, SDF, RXN, MRV, KET, CML): the structure as drawn,
   * not as the chemistry engine needs it. Labels that can't be read are kept as aliases; R1, R2 are
   * R# atoms with their numbers; an abbreviation's atoms are laid out at bond length away from the
   * rest and marked as a superatom S-group (so other programs show OMe, Boc as drawn); dative bonds
   * are coordination bonds (type 9) and hydrogen bonds type 10; bonds to metals are written as drawn
   * (no charges or dative bonds added for the engine); enhanced stereo and the chiral flag are
   * written. V2000 has no coordination or hydrogen bonds and no and/or stereo groups: a drawing with
   * them is written as V3000, and `v3000Because` says why.
   */
  files?: boolean;
  /**
   * With `files`: the structure's repeat groups with their brackets. One the drawing given was
   * drawn out from (expandNumbered) is written as a multiple group, so the file holds the whole
   * molecule and shows the group as drawn (this program reads one it wrote back as the brackets
   * and the drawn unit); one not drawn out as a structural repeat unit with its label. A group
   * whose units don't come out atom for atom alike in the file (an unusual label) is written
   * without its brackets.
   */
  repeats?: RepeatToWrite[];
}

/** Stands in for R groups when working out R/S: oganesson, heavier than any atom in a real drawing. */
const GENERIC_STAND_IN = 'Og';

/**
 * An R group label a file's number field can hold and give back the same (R1, R12): R0 and R01 are
 * labels of their own, which 0 (no R group, in M  RGP) or 1 would turn into R or R1, so they are
 * kept as aliases.
 */
export function numberedRGroup(label: string): RegExpExecArray | null {
  return /^R([1-9]\d{0,8})$/.exec(label);
}

/** A molfile atom: an element symbol (or R#, *, or a label kept as an alias), position in bond lengths. */
export interface MAtom {
  sym: string; x: number; y: number; /** Depth, in a 3-D molfile (a conformer); a drawing is flat. */ z?: number; charge: number; iso: number; rad?: number; map?: number; alias?: string;
  /**
   * The atom's whole valence, its bonds and hydrogens together, when its hydrogens are fixed as
   * written rather than worked out (N on its own is N, not NH3): V2000's vvv, V3000's VAL. 0 is
   * no valence at all (no bonds, no hydrogens).
   */
  val?: number;
  /** The R-group number of an R# atom (R1 → 1): V2000's M  RGP, V3000's RGROUPS. */
  rg?: number;
  /** Enhanced stereo of a stereocentre (V3000 collections only). */
  enh?: EnhancedStereo;
  /** A later atom of a label with stereo of its own: the drawn atom the label is on, whose structure's chiral flag it goes by. */
  own?: number;
  /** A later atom of a label: the drawn atom the label is on. */
  on?: number;
}
/**
 * A molfile bond between atoms counted from 0, with V2000's bond type and stereo numbers (1 up, 6
 * down, 4 either, 3 cis or trans). Types 9 (coordination, from the donor) and 10 (hydrogen bond)
 * exist only in V3000.
 */
export interface MBond {
  a: number; b: number; order: number; stereo: number;
  /**
   * A multicentre bond (V3000 only): `a` is a "*" atom standing for these atoms (counted from 0)
   * together, ENDPTS=; with `attach` 'ALL' a hapto bond to all of them (η⁵-Cp), with 'ANY' a
   * variable attachment to one of them (BIOVIA CTfile Formats, V3000 bond block, ATTACH=).
   */
  endpts?: number[];
  attach?: 'ALL' | 'ANY';
}

/** A superatom (abbreviation) S-group: its atoms (counted from 0, the first the one bonded to the rest) and its label. */
export interface MSgroup { atoms: number[]; label: string }

/**
 * A repeat group's brackets in a file (CTfile Formats 2020, S-groups). MUL, a multiple group: a
 * group labelled with a number drawn out in the file, `atoms` all its units' atoms (counted from 0;
 * the first unit's first, then each later unit's in the same order, as this program reads them
 * back), `parents` the first unit's (the one shown), `mult` the count. SRU, a structural repeat
 * unit: a group not drawn out (a polymer's n, or a count too large to draw out), `atoms` its one
 * unit, `label` as drawn. Each with its brackets as drawn (in bond lengths, y up; the labelled one
 * last), square or round.
 */
export interface MRepeat { kind: 'MUL' | 'SRU'; atoms: number[]; parents: number[]; mult: number; label: string; brackets: [number, number, number, number][]; round?: boolean; /** A file's unit joined head-to-head or either way round, not head-to-tail. */ otherWay?: boolean }

/**
 * A repeat group to write with its brackets (with `files`): the drawing's atoms of each unit, in
 * the same order in each (the first unit the drawn one; one unit only for a group not drawn out),
 * its count (MUL) or label (SRU), and its brackets' ends as drawn (the labelled bracket last).
 */
export interface RepeatToWrite { kind: 'MUL' | 'SRU'; units: number[][]; mult: number; label: string; brackets: [{ x: number; y: number }, { x: number; y: number }][]; round?: boolean; /** The labeled bracket, of one not drawn out. */ id?: number; /** Whether a text box read as chemistry, its middle here, is in the group too (groupsRound). */ holds?: (p: Vec) => boolean }

/** What a connection table holds besides atoms and bonds. */
export interface CtabExtra {
  /** Abbreviations written out as atoms: superatom S-groups (V2000 M  STY/SAL/SBL/SMT, V3000 SGROUP SUP). */
  sgroups?: MSgroup[];
  /** The chiral flag: the wedges show the absolute configuration (1), not only the relative one (0). */
  chiral?: boolean;
  /** Repeat groups: drawn out, as multiple groups, or not, as repeat units (V2000 M  STY … MUL or SRU, V3000 SGROUP MUL or SRU). */
  repeats?: MRepeat[];
}

/**
 * Whether a label is a nitrogen (or phosphorus) joined to a metal, NLi or NMgBr. In a ring drawn with a circle, whether
 * that bond is its own (N-lithiopyrrole) or its lone pair given (a pyridine's N) depends on its double bonds.
 */
function metalOnNitrogen(label: string): boolean {
  const g = labelGraph(label, 2), first = g?.atoms[0];
  return !!first && (first.z === 7 || first.z === 15) && g.bonds.some((b) => (b.a === 0 || b.b === 0) && isMetal(g.atoms[b.a === 0 ? b.b : b.a].z));
}

/** Why a connection table can't be written as V2000 (null when it can): V2000 has no coordination or hydrogen bonds and no enhanced stereo. */
export function needsV3000(atoms: MAtom[], bonds: MBond[]): string | null {
  const why: string[] = [];
  if (bonds.some((b) => b.order === 9)) why.push('coordination (dative) bonds');
  if (bonds.some((b) => b.order === 10)) why.push('hydrogen bonds');
  if (atoms.some((a) => a.enh && a.enh.type !== 'abs')) why.push('and/or stereo groups');
  if (bonds.some((b) => b.endpts)) why.push('hapto (multicenter) or variable attachment bonds');
  const fields = atomFieldsV3000(atoms);
  if (fields) why.push(fields);
  return why.length ? why.join(' and ') : null;
}

/** Reasons to use V3000 for atom fields that have only three columns in V2000, or coordinates wider than its ten. */
function atomFieldsV3000(atoms: MAtom[]): string | null {
  const why: string[] = [];
  if (atoms.some((a) => (a.map ?? 0) > 999)) why.push('atom-atom map numbers over 999');
  if (atoms.some((a) => a.iso > 999)) why.push('isotope numbers over 999');
  if (atoms.some((a) => (a.rg ?? 0) > 999)) why.push('R-group numbers over 999');
  // (V2000's coordinates have ten columns each, four decimals: fitsV2000)
  if (atoms.some((a) => !fitsV2000(a.x) || !fitsV2000(a.y) || !fitsV2000(a.z ?? 0))) why.push('coordinates this far from the origin');
  return why.length ? why.join(' and ') : null;
}

/** Text on one line, for a molfile's name line, an alias or a superatom's label: a line break in it would start a new line of the file. */
const oneLine = (t: string) => t.replace(/[\r\n\t\f\v\u2028\u2029]+/g, ' ');

/** Each atom's bonds, as indices into `bonds` in order: for S-groups' bonds without going through every bond per group. */
export function bondsByAtomIndex(bonds: readonly { a: number; b: number }[]): Map<number, number[]> {
  const out = new Map<number, number[]>();
  const put = (i: number, k: number) => { const l = out.get(i); if (l) l.push(k); else out.set(i, [k]); };
  bonds.forEach((b, k) => { put(b.a, k); if (b.b !== b.a) put(b.b, k); });
  return out;
}

/** The bonds (counted from 0) that join an S-group's atoms to the rest, in order (byAtom: bondsByAtomIndex of `bonds`). */
function crossingBonds(g: MSgroup, bonds: MBond[], byAtom = bondsByAtomIndex(bonds)): number[] {
  const inG = new Set(g.atoms);
  const near = new Set<number>();
  for (const i of inG) for (const k of byAtom.get(i) ?? []) near.add(k);
  return [...near].sort((u, v) => u - v).filter((k) => inG.has(bonds[k].a) !== inG.has(bonds[k].b));
}

/**
 * A superatom group's attachment points (CTfile Formats 2020: V2000 "M  SAP", V3000 "SAP="): for each
 * bond that leaves the group, the group's atom on it, no leaving atom (0: nothing is removed when the
 * group is expanded or contracted), and an id counting from 1. Some programs need these to show the
 * group contracted (review F1-R14).
 */
export function attachPoints(g: MSgroup, bonds: MBond[], byAtom = bondsByAtomIndex(bonds), crossing = crossingBonds(g, bonds, byAtom)): { atom: number; id: string }[] {
  const inG = new Set(g.atoms);
  return crossing.map((k, j) => ({ atom: inG.has(bonds[k].a) ? bonds[k].a : bonds[k].b, id: String(j + 1) }));
}

/**
 * The connection table of a V3000 molfile ("M  V30 BEGIN CTAB" … "M  V30 END CTAB"), from BIOVIA's
 * CTfile Formats (2020), V3000 section: atoms with CHG=, MASS=, RAD=, VAL=, RGROUPS= and their map
 * number; bonds with CFG= (1 up, 2 either, 3 down) and types 9 (coordination) and 10 (hydrogen);
 * superatom S-groups (SUP with ATOMS=, XBONDS=, LABEL= and SAP=); enhanced stereo as the collections
 * MDLV30/STEABS, MDLV30/STERACn (and) and MDLV30/STERELn (or); the chiral flag in COUNTS. A label
 * kept as an alias is a "*" atom in a one-atom SUP group with the label (quoted when it has spaces). Lines longer than 80 characters
 * go on to the next with "-".
 */
export function v3000Ctab(atoms: MAtom[], bonds: MBond[], extra: CtabExtra = {}): string[] {
  const n = molCoord;
  // (a value with a space, quote, bracket or "=", or one ending in "-" (Cl-, AcO-), which would read
  // as going on to the next line, goes in double quotes, a quote in it doubled; review F1c-R01)
  const q = (t: string) => (/[\s"()=]|-$/.test(t) || t === '' ? `"${t.replace(/"/g, '""')}"` : t);
  // a label kept as an alias is a "*" atom with a one-atom superatom group holding the label (so no
  // program reads Ar, aryl, as argon; review F1-R06)
  const type = (a: MAtom) => q(a.alias ? '*' : a.sym);
  const sgroups = [...(extra.sgroups ?? []).filter((g) => g.atoms.length && g.label).map((g) => ({ ...g, label: oneLine(g.label) })),
    ...atoms.flatMap((a, i) => (a.alias ? [{ atoms: [i], label: oneLine(a.alias) }] : []))];
  const reps = extra.repeats ?? [];
  const out = ['BEGIN CTAB', `COUNTS ${atoms.length} ${bonds.length} ${sgroups.length + reps.length} 0 ${extra.chiral ? 1 : 0}`, 'BEGIN ATOM'];
  atoms.forEach((a, i) => out.push([i + 1, type(a), n(a.x), n(a.y), n(a.z ?? 0), a.map ?? 0,
    ...(a.charge ? [`CHG=${a.charge}`] : []), ...(a.rad ? [`RAD=${a.rad}`] : []), ...(a.val !== undefined ? [`VAL=${a.val || -1}`] : []), ...(a.iso ? [`MASS=${a.iso}`] : []),
    ...(a.rg ? [`RGROUPS=(1 ${a.rg})`] : [])].join(' ')));
  out.push('END ATOM');
  if (bonds.length) {
    out.push('BEGIN BOND');
    bonds.forEach((b, i) => out.push([i + 1, b.order, b.a + 1, b.b + 1, ...(b.stereo === 1 ? ['CFG=1'] : b.stereo === 6 ? ['CFG=3'] : b.stereo === 4 || b.stereo === 3 ? ['CFG=2'] : []),
      ...(b.endpts?.length ? [`ENDPTS=(${b.endpts.length} ${b.endpts.map((k) => k + 1).join(' ')})`, `ATTACH=${b.attach ?? 'ALL'}`] : [])].join(' ')));
    out.push('END BOND');
  }
  if (sgroups.length || reps.length) {
    out.push('BEGIN SGROUP');
    const byAtom = bondsByAtomIndex(bonds);
    const ones = (ids: number[]) => `(${ids.length} ${ids.map((k) => k + 1).join(' ')})`;
    sgroups.forEach((g, i) => {
      const x = crossingBonds(g, bonds, byAtom);
      const sap = attachPoints(g, bonds, byAtom, x).map((p) => ` SAP=(3 ${p.atom + 1} 0 ${p.id})`).join('');
      out.push(`${i + 1} SUP 0 ATOMS=(${g.atoms.length} ${g.atoms.map((k) => k + 1).join(' ')})${x.length ? ` XBONDS=(${x.length} ${x.map((k) => k + 1).join(' ')})` : ''} LABEL=${q(g.label)}${sap}`);
    });
    // (repeat groups: CTfile Formats 2020, V3000 Sgroup block, MUL with ATOMS, PATOMS, XBONDS and
    // MULT, SRU with ATOMS, XBONDS and LABEL, each with a BRKXYZ for each bracket and BRKTYP=PAREN
    // for round ones)
    reps.forEach((r, j) => {
      const x = crossingBonds({ atoms: r.atoms, label: '' }, bonds, byAtom);
      const brk = r.brackets.map(([x1, y1, x2, y2]) => ` BRKXYZ=(9 ${n(x1)} ${n(y1)} 0 ${n(x2)} ${n(y2)} 0 0 0 0)`).join('');
      const what = r.kind === 'MUL' ? ` PATOMS=${ones(r.parents)} MULT=${r.mult}` : ` LABEL=${q(oneLine(r.label))}`;
      out.push(`${sgroups.length + j + 1} ${r.kind} 0 ATOMS=${ones(r.atoms)}${x.length ? ` XBONDS=${ones(x)}` : ''}${what}${brk}${r.round ? ' BRKTYP=PAREN' : ''}`);
    });
    out.push('END SGROUP');
  }
  const coll: string[] = [];
  const list = (ids: number[]) => `ATOMS=(${ids.length} ${ids.map((k) => k + 1).join(' ')})`;
  const abs = atoms.flatMap((a, i) => (a.enh?.type === 'abs' ? [i] : []));
  if (abs.length) coll.push(`MDLV30/STEABS ${list(abs)}`);
  // (each group's atoms gathered in one pass over the atoms, not one pass for each group: a record with thousands of
  // groups would otherwise take seconds)
  for (const [kind, tag] of [['and', 'STERAC'], ['or', 'STEREL']] as const) {
    const groups = new Map<number, number[]>();
    atoms.forEach((a, i) => {
      if (a.enh?.type !== kind) return;
      const g = a.enh.group ?? 1, at = groups.get(g);
      if (at) at.push(i); else groups.set(g, [i]);
    });
    for (const g of [...groups.keys()].sort((p, r) => p - r)) coll.push(`MDLV30/${tag}${g} ${list(groups.get(g)!)}`);
  }
  if (coll.length) out.push('BEGIN COLLECTION', ...coll, 'END COLLECTION');
  out.push('END CTAB');
  return out.flatMap(v30Lines);
}

/** A whole V3000 molfile: three header lines, the counts line, the connection table and M  END. */
export function v3000Molfile(head: string[], atoms: MAtom[], bonds: MBond[], extra: CtabExtra = {}): string {
  return [...head.map(oneLine), '  0  0  0     0  0            999 V3000', ...v3000Ctab(atoms, bonds, extra), 'M  END', ''].join('\n');
}

const i3 = (v: number) => String(v).padStart(3);

/**
 * A whole V2000 molfile, from BIOVIA's CTfile Formats (2020), V2000 section: the counts line (with
 * the chiral flag), the atom block (valence in vvv, map number in mmm), the bond block, A alias
 * lines, then the properties block: M  CHG, ISO, RAD, RGP (R-group numbers on R# atoms) and the
 * superatom S-groups (M  STY … SUP, SAL, SBL, SAP, SMT), and M  END. Coordination and hydrogen
 * bonds (types 9 and 10) and enhanced stereo are V3000 only; see needsV3000.
 */
export function v2000Molfile(head: string[], atoms: MAtom[], bonds: MBond[], extra: CtabExtra = {}): string {
  const lines: string[] = head.map(oneLine);
  lines.push(`${i3(atoms.length)}${i3(bonds.length)}  0  0${i3(extra.chiral ? 1 : 0)}  0  0  0  0  0999 V2000`);
  for (const a of atoms) {
    // (after the symbol, the sixth number is the valence, 15 for none, and the tenth the atom-atom map number)
    const val = a.val === undefined ? 0 : a.val || 15;
    lines.push(`${molCoord(a.x).padStart(10)}${molCoord(a.y).padStart(10)}${molCoord(a.z ?? 0).padStart(10)} ${a.sym.padEnd(3)} 0  0  0  0  0${i3(val)}  0  0  0${i3(a.map ?? 0)}  0  0`);
  }
  for (const b of bonds) lines.push(`${i3(b.a + 1)}${i3(b.b + 1)}${i3(b.order)}${i3(b.stereo)}`);
  // (an alias on its own line that would read as a line of the file, $$$$ ending an SD record or
  // M  END, is written after a space: readers trim it off)
  atoms.forEach((a, i) => { if (a.alias) lines.push(`A  ${i3(i + 1)}`, oneLine(a.alias).replace(/^(?=\$\$\$\$|M {2})/, ' ')); });
  const prop = (tag: string, vals: (readonly [number, number])[]) => {
    for (let k = 0; k < vals.length; k += 8) {
      const part = vals.slice(k, k + 8);
      lines.push(`M  ${tag}${i3(part.length)}` + part.map(([i, v]) => ` ${i3(i + 1)} ${i3(v)}`).join(''));
    }
  };
  prop('CHG', atoms.map((a, i) => [i, a.charge] as const).filter(([, c]) => c !== 0));
  prop('ISO', atoms.map((a, i) => [i, a.iso] as const).filter(([, m]) => m > 0));
  prop('RAD', atoms.map((a, i) => [i, a.rad ?? 0] as const).filter(([, r]) => r > 0));
  prop('RGP', atoms.map((a, i) => [i, a.rg ?? 0] as const).filter(([, r]) => r > 0));
  const sgroups = (extra.sgroups ?? []).filter((g) => g.atoms.length && g.label);
  for (let k = 0; k < sgroups.length; k += 8) {
    const part = sgroups.slice(k, k + 8);
    lines.push(`M  STY${i3(part.length)}` + part.map((_, j) => ` ${i3(k + j + 1)} SUP`).join(''));
  }
  const byAtom = sgroups.length ? bondsByAtomIndex(bonds) : new Map<number, number[]>();
  sgroups.forEach((g, j) => {
    const s = i3(j + 1);
    const each = (tag: string, ids: number[]) => {
      for (let k = 0; k < ids.length; k += 15) {
        const part = ids.slice(k, k + 15);
        lines.push(`M  ${tag} ${s}${i3(part.length)}` + part.map((v) => ` ${i3(v + 1)}`).join(''));
      }
    };
    each('SAL', g.atoms);
    const crossing = crossingBonds(g, bonds, byAtom);
    each('SBL', crossing);
    const sap = attachPoints(g, bonds, byAtom, crossing);
    // M  SAP sssnn6 iii ooo cc: up to six points a line (attachment atom, leaving atom, id)
    for (let k = 0; k < sap.length; k += 6) {
      const part = sap.slice(k, k + 6);
      lines.push(`M  SAP ${s}${i3(part.length)}` + part.map((p) => ` ${i3(p.atom + 1)} ${i3(0)} ${p.id.padEnd(2)}`).join(''));
    }
    lines.push(`M  SMT ${s} ${oneLine(g.label)}`);
  });
  // repeat groups after the superatoms, numbered on from them (CTfile Formats 2020, V2000
  // properties block: STY MUL or SRU, SAL every unit's atoms, SPA the shown unit's (MUL), SBL the
  // bonds crossing the brackets, SMT the count (MUL) or label (SRU), SDI each bracket, SBT 1 for
  // round brackets)
  const reps = extra.repeats ?? [];
  for (let k = 0; k < reps.length; k += 8) {
    const part = reps.slice(k, k + 8);
    lines.push(`M  STY${i3(part.length)}` + part.map((r, j) => ` ${i3(sgroups.length + k + j + 1)} ${r.kind}`).join(''));
  }
  const round = reps.flatMap((r, j) => (r.round ? [sgroups.length + j + 1] : []));
  for (let k = 0; k < round.length; k += 8) {
    const part = round.slice(k, k + 8);
    lines.push(`M  SBT${i3(part.length)}` + part.map((n) => ` ${i3(n)} ${i3(1)}`).join(''));
  }
  const repBonds = reps.length ? bondsByAtomIndex(bonds) : new Map<number, number[]>();
  reps.forEach((r, j) => {
    const s = i3(sgroups.length + j + 1);
    const each = (tag: string, ids: number[]) => {
      for (let k = 0; k < ids.length; k += 15) {
        const part = ids.slice(k, k + 15);
        lines.push(`M  ${tag} ${s}${i3(part.length)}` + part.map((v) => ` ${i3(v + 1)}`).join(''));
      }
    };
    each('SAL', r.atoms);
    if (r.kind === 'MUL') each('SPA', r.parents);
    each('SBL', crossingBonds({ atoms: r.atoms, label: '' }, bonds, repBonds));
    for (const [x1, y1, x2, y2] of r.brackets) lines.push(`M  SDI ${s}  4${[x1, y1, x2, y2].map((v) => molCoord(v).padStart(10)).join('')}`);
    lines.push(`M  SMT ${s} ${r.kind === 'MUL' ? r.mult : oneLine(r.label)}`);
  });
  lines.push('M  END');
  return lines.join('\n') + '\n';
}

/**
 * A lone label's graph for a file with its neutral ligands' coordination bonds (Fe(CO)5,
 * PdCl2(PPh3)2), or null when it has none or doesn't read as the same atoms as `engine`, the
 * graph the chemistry engine gets.
 */
function ligandsAsFiled(label: string, engine: MiniGraph): MiniGraph | null {
  const lg = labelGraph(label, 0);
  const gp = lg && givenPairs(lg, label, { files: true, ext: 0 });
  if (!gp || !gp.bonds.some((b) => b.order === 9)) return null;
  const heavy = (g: MiniGraph) => g.atoms.filter((x) => x.z !== 1 || x.iso).map((x) => `${x.z}/${x.charge}/${x.iso ?? 0}`).sort().join(',');
  return heavy(gp) === heavy(engine) ? gp : null;
}

/** T on its own as an atom's label, tritium, read as D is (in a text box a T alone is a temperature). */
const loneTritium = (label: string): Species | null => (label.trim() !== 'T' ? null
  : { body: 'T', written: 0, charge: 0, graph: { atoms: [{ z: 1, charge: 0, aromatic: false, dummy: false, iso: 3, hCount: 0 }], bonds: [] }, name: 'T radical', kind: 'radical' });

/**
 * Whether a label is written to a file as a superatom group, so it comes back as the label: any
 * label of several atoms, and a one-atom label that is more than its atom's element with
 * hydrogens, and on a structure a charge (Me, DCM's Cl… but not N, OH, NH2, or bonded NH2+, on N, which read back as the element; review F1b-R02),
 * nor D or T.
 */
function asGroup(g: MiniGraph, label: string, z: number | undefined, bonded = false): boolean {
  // (D and T are hydrogen with its mass, which every format holds: never a group; review F1c-R02)
  if (g.atoms.length === 1 && (label === 'D' || label === 'T') && g.atoms[0].z === 1) return false;
  // (a charge typed at the end of a label on a structure, N+ or NH2+, is the atom's, written with the
  // hydrogens the label shows as for N: it reads back as the element too. An ion on its own, Cl-, keeps
  // its label: review F1c-R01)
  const bare = bonded && z !== undefined ? labelWithoutCharge(label, z) : label;
  return g.atoms.length > 1 || (g.atoms.length === 1 && (z === undefined || labelHydrogens(bare, z) === null || g.atoms[0].z !== z));
}

/**
 * The element a one-atom label stands for: the atom's own, or the label's element when the label
 * was typed hydrogen first (HN, H2C), which gives the atom the first letter's element, H, and the metal
 * of a hydride ion, ReH9 with its charge beside it.
 */
function labelZ(g: MiniGraph, z: number | undefined): number | undefined {
  return (z === 1 || (isMetal(g.atoms[0]?.z ?? 0) && (g.atoms[0].hCount ?? 0) > (hasImplicitH(g.atoms[0].z) || GROUP_13.has(g.atoms[0].z) ? 4 : 0))) && g.atoms.length === 1 && g.atoms[0].z !== 1 ? g.atoms[0].z : z;
}

const STATED_H = statedH;
/** A halogen: its cation on its own is Cl⁺ where it is drawn so. */
const HALOGEN: ReadonlySet<number> = new Set([9, 17, 35, 53, 85]);
/** The valence to write for a halogen's cation with no bonds: the hydrogens it is written with, H2Cl⁺, or none, Cl⁺, as other programs take one with nothing stated either way. */
const haloniumValence = (ga: { z: number; hCount?: number; dummy?: boolean }, charge: number): number | undefined => (HALOGEN.has(ga.z) && !ga.dummy && charge > 0 ? ga.hCount ?? 0 : undefined);
/** Elements a label can show with two bonds and no hydrogens: a carbene's C, the Si and Ge of SiF2 and GeCl2, the Bi of BiO. */
const DIVALENT: ReadonlySet<number> = new Set([6, 14, 32, 83]);

/**
 * The valence to write for a label's atom that states its hydrogens (the H4 of PbH4) on an element
 * whose hydrogens the engine works out otherwise (STATED_H): its bonds in the label (`used`) and
 * those hydrogens; undefined for any other atom, one with no hydrogens written, or a count past the
 * element's highest valence (left to the engine, which says what is wrong with it). `given`: how many of the bonds are an
 * isocyanide's to a main-group metal, its pair given, which take none of that valence (labelAdductsAsAte).
 */
function statedValence(ga: { z: number; hCount?: number; charge: number }, used: number, charge = ga.charge, oxo = false, given = 0): number | undefined {
  // (a hypophosphite's or phosphite's P–H too, H2PO2−: with a P=O (`oxo`) and three bonds or more the engine adds no hydrogen of its own)
  // (and an anion of silicon or phosphorus with more bonds than it has uncharged, SiH2Cl2(py)2 or SiH2F4 2−)
  const ate = charge < 0 && [14, 15, 32, 33, 51].includes(ga.z) && used + (ga.hCount ?? 0) > (maxValence(ga.z, 0) ?? 0);
  if (!ga.hCount || !(STATED_H(ga.z) || ate || (oxo && !charge && [15, 33].includes(ga.z) && used + ga.hCount === 5))) return undefined;
  const val = Math.round(used) + ga.hCount;
  // (an anion holds one more bond for each −: SnH5−, and beryllium up to four, BeH3−)
  const max = ga.z === 4 && charge < 0 ? Math.min(4, 2 - charge) : hypervalentAnionMax(ga.z, charge) ?? maxValence(ga.z, charge);
  return max !== undefined && val - given > max ? undefined : val;
}

/**
 * The valence to write for an unlabelled atom of an element whose hydrogens the engine works out
 * otherwise than the app's rule (STATED_H with a rule of its own: tin): its bonds as written and the
 * rule's hydrogens (a tin radical's too, the H3 of SnH3•). Undefined for any other atom, one beside
 * a 1½ bond, or one with a dative bond or a bond to an η-bonded ligand's centre.
 */
function unlabelledStatedValence(doc: Doc, id: number, a: { z: number; charge: number; radical?: 'singlet' | 'doublet' | 'triplet' }, dative: Set<number>, kekule: ReadonlyMap<number, number>, extraCharge: number): number | undefined {
  if (!STATED_H(a.z) || !hasImplicitH(a.z)) return undefined;
  // (not one bonded to an η-bonded ring or chain's centre, stannocene's Sn, or with a dative bond:
  // the engine's own count stands there, as before)
  const bonds = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!);
  if (bonds.some((b) => b.display === 'dative' || dative.has(b.id) || doc.atoms.get(b.a1 === id ? b.a2 : b.a1)?.multi)) return undefined;
  const orders = bonds.filter((b) => !outsideValence(b)).map((b) => kekule.get(b.id) ?? b.order);
  if (orders.some((o) => o !== 1 && o !== 2 && o !== 3)) return undefined;
  // (valenceSum has a radical's electrons in it)
  const h = implicitHydrogens(a.z, doc.valenceSum(id), a.charge);
  return statedValence({ z: a.z, hCount: h, charge: a.charge + extraCharge }, orders.reduce((t, o) => t + o, 0));
}

/**
 * The valence to write for a bonded atom labelled with its element and the hydrogens it shows (N,
 * NH, CH on a structure) when the valence rule would give it another number of hydrogens: its
 * bonds and those hydrogens (`label` without a charge typed at its end, whose charge is in `charge`).
 * Undefined for any other label, for a count the rule already gives
 * or one above it, and beside a 1½ or partial bond, where the count depends on the ring.
 */
export function shownValence(doc: Doc, id: number, label: string, z: number, charge: number, dative: Set<number> = new Set(), written?: ReadonlyMap<number, number>, kekule?: ReadonlyMap<number, number>, oxides?: ReadonlySet<number>): number | undefined {
  const shown = labelHydrogens(label, z);
  if (shown === null || z === 1) return undefined;
  // (an element's ion on its own, typed or read from a file with no hydrogens, ¹⁸O²⁺ or ¹¹⁹Sn²⁺: it has none, where the rule gives it some)
  const lone = doc.atoms.get(id);
  if (lone?.label && !lone.group && !(lone.fileLabel && lone.hByRule) && lone.charge && label === SYMBOLS[z] && !doc.degree(id) && ruleHydrogens(z, 0, charge, lone.radical) > 0) return 0;
  // (tin, lead, aluminum: the hydrogens the label shows, which the engine would count otherwise, CH3SnH3 not CH3SnH)
  // (a 1½ bond counts as the file writes it, `kekule`: single or double, or aromatic, 1½, so an SnH2
  // between two 1½ bonds keeps its hydrogens)
  if (STATED_H(z) && shown) {
    const orders = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b) && !dative.has(b.id))
      .map((b) => (b.order === 1.5 ? kekule?.get(b.id) ?? 1.5 : b.order));
    if (orders.some((o) => o !== 1 && o !== 1.5 && o !== 2 && o !== 3)) return undefined;
    return statedValence({ z, hCount: shown, charge }, orders.reduce((t, o) => t + o, 0));
  }
  // (a bare Pb or Al on a structure shows no hydrogens, as a bare Sn: its bonds only, Me3Pb not Me3PbH)
  if (STATED_H(z) && shown === 0 && maxValence(z, charge) !== undefined) {
    const self = doc.atoms.get(id);
    if (self?.fileLabel && self.hByRule) return undefined;
    // (a 1½ bond as the file writes it, `kekule`, as above: a bare Sn between two 1½ bonds too)
    const orders = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b) && !dative.has(b.id))
      .map((b) => (b.order === 1.5 ? kekule?.get(b.id) ?? 1.5 : b.order));
    if (!orders.length || orders.some((o) => o !== 1 && o !== 2 && o !== 3)) return undefined;
    const own = orders.reduce((t, o) => t + o, 0);
    return own > maxValence(z, charge)! ? undefined : own;
  }
  if (!hasImplicitH(z)) return undefined;
  // (a ChemDraw file's label with no hydrogen count of its own: its hydrogens are the rule's, as ChemDraw reads it)
  const self = doc.atoms.get(id);
  if (self?.fileLabel && self.hByRule) return undefined;
  // (a single or double bond of an η-bonded ligand written out Kekulé counts as written, not as
  // drawn: `written`. One drawn 1½ gives the label no valence of its own, as before)
  const orders = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => (!outsideValence(b) || oxides?.has(b.id)) && !dative.has(b.id))
    .map((b) => (b.order === 1.5 && !lone?.charge ? b.order : written?.get(b.id) ?? b.order));
  if (!orders.length || orders.some((o) => o !== 1 && o !== 2 && o !== 3)) return undefined;
  const own = orders.reduce((t, o) => t + o, 0);
  const a = doc.atoms.get(id);
  // (only fewer hydrogens than the rule: more, as on a neutral NH3 bonded to carbon, is a label
  // that can't be right, which the chemistry engine would turn down whole; it is left to the rule,
  // and Check Structure says so: review F8a-R05)
  if (shown >= ruleHydrogens(z, own, charge, a?.radical)) return undefined;
  return own + shown;
}

/**
 * A reaction step's species as molfiles: `file`, the one an RXN file holds (as Save As MOL writes
 * it, V2000 unless it can't be; made when first asked for), and `engine`, the one the chemistry engine reads for its formula and SMILES (numbered
 * repeat groups drawn out). With `smiles` (Copy As ▸ Reaction
 * SMILES) the engine's has the drawn and/or stereo groups too, so the SMILES keeps them as
 * CXSMILES and a racemate isn't copied as one enantiomer.
 */
export function speciesMolfiles(doc: Doc, atomIds: Set<number>, title: string, opts: { species?: MolfileOptions['species']; maps?: boolean; smiles?: boolean }): { file: MolExport; engine: MolExport } {
  // (the file's as drawn, as Save As MOL writes it: coordination and hydrogen bonds, numbered R
  // groups, and each numbered repeat group drawn out with its brackets, so an RXN file's species is
  // the compound drawn, hexane for CH3-[CH2]4-CH3, never the propane its drawn atoms alone are)
  // (`groupsAcross`: the and/or group of a Rac or Rel flag numbered across the drawing, as this
  // program reads an RXN file it wrote back, so two flagged species stay two groups.) Made only
  // when asked for (Copy Reaction as RXN): Check Balance, the Assistant and Copy Reaction as SMILES
  // need only the engine's, and drawing out a repeat group for a file is work they needn't do.
  let file: MolExport | undefined;
  const made = () => (file ??= savedMolfile(doc, [...atomIds], title, { ...(opts.species ? { species: opts.species } : {}), ...(opts.maps ? { maps: true } : {}), groupsAcross: true }));
  // (the engine's with each numbered repeat group drawn out, as every SMILES and weight is made:
  // CH3-[CH2]4-CH3 is hexane; `repeatLeft` says one could not be, and a caller gives none of its)
  const engine = drawnOutMolfile(doc, atomIds, { ...(opts.species ? { species: opts.species } : {}), ...(opts.maps ? { maps: true } : {}), ...(opts.smiles ? { enhanced: true } : {}) });
  return { get file() { return made(); }, engine };
}

/**
 * A structure's repeat groups to write with their brackets (MolfileOptions.repeats), so its kept
 * molfile reads back here as drawn: each one drawn out in `x` (expandNumbered of `doc`) as a
 * multiple group (the file holds the whole molecule), a group labelled 1 as one of one unit, and
 * one not drawn out (a polymer's n, a count too large to draw out) as a structural repeat unit with
 * its label, which reads back so that no formula or weight is given for a count left (numberedLeft).
 * A numbered group held in or holding another drawn out is written drawn out, without its
 * brackets; one not drawn out round a group drawn out is written with every atom it holds.
 */
export function repeatsToWrite(doc: Doc, ids: Iterable<number>, x: RepeatExpansion | null, dropped?: RepeatGroup[], given: readonly RepeatGroup[] = visibleRepeatGroups(doc)): RepeatToWrite[] {
  const mine = new Set(ids);
  // (a bracket that marks an ion's charge, a radical or a transition state repeats nothing, so it is no unit of
  // a file, whichever path asks for one: the Analysis panel and the command line leave the charged ones in,
  // since the charge is theirs to count)
  const groups = withoutStrays(doc, withoutIons(given));
  // (by the labelled bracket: repeatGroups makes new objects each time it is asked)
  const drawn = new Map((x?.drawn ?? []).map((d) => [d.group.label.id, d]));
  const spine = (s: Shape) => [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }] as [{ x: number; y: number }, { x: number; y: number }];
  // (a group drawn out moves what is beyond it along, so a bracket goes with the atom it is drawn
  // beside: the atom its bond crosses from, or the nearest of its atoms where no bond crosses it. A
  // bond that now leaves the last copy, of a group drawn out inside this one, takes it there)
  const origin = new Map<number, number>();
  for (const d of x?.drawn ?? []) for (const u of d.units.slice(1)) for (const [from, copy] of u) origin.set(copy, origin.get(from) ?? from);
  const placed = (g: RepeatGroup, s: Shape, shown: boolean) => {
    const line = spine(s);
    if (!x) return line;
    const mid = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
    const at = g.spines.findIndex(([p, q]) => Math.hypot((p.x + q.x) / 2 - mid.x, (p.y + q.y) / 2 - mid.y) < 1e-6);
    // (a bond that leaves the group past the ends of its brackets, a branch's, is listed with the first one: only a bond across this one counts)
    const ends = at < 0 ? undefined : g.spines[at];
    const c = ends && g.crossing.find((k) => { const b = doc.bonds.get(k.bond)!; return k.spine === at && crosses(doc.atoms.get(b.a1)!, doc.atoms.get(b.a2)!, ends[0], ends[1]); });
    const far = (id: number) => { const a = doc.atoms.get(id)!; return Math.hypot(a.x - mid.x, a.y - mid.y); };
    const beside = c?.inner ?? g.inner.reduce((p, q) => (far(q) < far(p) ? q : p));
    const own = new Set(g.inner);
    const joins = c && !shown ? x.moved.get(c.bond) : undefined;
    const last = joins?.find((id) => own.has(origin.get(id) ?? id));
    const was = doc.atoms.get(beside)!, now = x.doc.atoms.get(last ?? beside);
    if (!now) return line;
    const dx = now.x - was.x, dy = now.y - was.y;
    return line.map((p) => ({ x: p.x + dx, y: p.y + dy })) as typeof line;
  };
  const out: RepeatToWrite[] = [];
  const repeated = groups.filter((g) => g.count !== 1 && g.inner.some((id) => mine.has(id)));
  for (const g of groups) {
    if (!g.inner.length || !g.inner.every((id) => mine.has(id))) continue;
    const own = drawn.has(g.label.id) || g.count === 1;
    const brackets = g.other === g.label ? [placed(g, g.label, own)] : [placed(g, g.other, own), placed(g, g.label, own)];
    const round = g.label.bracket === 'round' ? { round: true } : {};
    const holds = (p: Vec) => (g.count === 1 ? !groupsRound(repeated, p).length && !!groupsRound([g], p).length : groupsRound(repeated, p).includes(g));
    const d = drawn.get(g.label.id);
    if (d) {
      if (d.nested) continue;
      const order = [...d.units[0].keys()];
      out.push({ kind: 'MUL', units: d.units.map((u) => order.map((id) => u.get(id)!)), mult: d.units.length, label: g.text, brackets, holds, ...round });
    } else if (g.count === 1) out.push({ kind: 'MUL', units: [g.inner], mult: 1, label: g.text, brackets, holds, ...round });
    else {
      // (inside a group drawn out, its copies made: not written as one unit. One round groups drawn
      // out (a polymer's n, or a count too large, round a numbered group) is written with every atom
      // it holds, the inner groups' copies too, so it keeps its brackets and its count, and no
      // formula or weight of one unit is given for it: keptNumberedLeft)
      const own = new Set(g.inner);
      const held = [...drawn.values()].filter((o) => o.group.inner.every((id) => own.has(id)));
      // (one partly in a group drawn out has no unit of its own to keep: written as one unit, and said)
      if ([...drawn.values()].some((o) => !held.includes(o) && g.inner.some((id) => o.group.inner.includes(id)))) { dropped?.push(g); continue; }
      const all = [...new Set([...g.inner, ...held.flatMap((o) => o.units.flatMap((u) => [...u.values()]))])];
      out.push({ kind: 'SRU', units: [all], mult: 0, label: g.text, brackets, holds, ...round, id: g.label.id });
    }
  }
  return out;
}

/**
 * These atoms, with the hydrogens their stereocentres are read by where those were left out (hydrogensReadBy), and
 * those left out of a repeat group taken otherwise whole (hydrogensOfGroups).
 */
export function withHydrogensReadBy(doc: Doc, atomIds: Iterable<number>, groups: readonly RepeatGroup[]): number[] {
  const ids = [...atomIds], mine = new Set(ids);
  for (const id of hydrogensReadBy(doc, mine)) if (!mine.has(id)) { mine.add(id); ids.push(id); }
  return [...ids, ...hydrogensOfGroups(doc, mine, groups)];
}

/**
 * A structure's molfile for a file other programs open (Save As MOL, Copy as Molfile Text, each
 * species of Copy Reaction as RXN): written as drawn (`files`: R1 and R2 as numbered R# atoms,
 * dative bonds as coordination bonds, labels as superatom groups), with each numbered repeat group
 * drawn out and written with its brackets as a multiple group, a polymer's n as a structural repeat
 * unit (BIOVIA CTfile Formats 2020): every program reads the whole molecule, CH3-[CH2]4-CH3 as
 * hexane, and this program reads it back as drawn; never the propane the drawn atoms alone are, nor,
 * for a molfile of this program's read and written again (Batch Convert), its unit alone. V3000
 * past 999 atoms or bonds, which V2000 can't count.
 */
export function savedMolfile(doc: Doc, ids: number[], name: string, o: Pick<MolfileOptions, 'species' | 'maps' | 'v3000' | 'keepOrder' | 'groupsAcross' | 'held' | 'flagOwners' | 'drawing'> = {}): MolExport {
  ids = [...ids];
  const alone = o.held ? null : withoutAcceptors(doc, new Set(ids), o.flagOwners);
  if (alone) return savedMolfile(alone.doc, alone.ids, name, { ...o, held: alone.held, flagOwners: alone.owners, drawing: o.drawing ?? doc });
  // (brackets marked ‡, • or with a charge repeat nothing: a molfile has no place for them)
  const groups = ids.length ? withoutStrays(doc, withoutIons(visibleRepeatGroups(doc))) : [];
  // (before its repeat groups are looked at: one with a hydrogen left out isn't whole)
  if (groups.length) ids = withHydrogensReadBy(doc, ids, groups);
  const x = groups.length ? expandNumbered(doc, ids, groups, undefined, o.species, o.held) : null;
  const dropped: RepeatGroup[] = [];
  const reps = groups.length ? repeatsToWrite(doc, ids, x, dropped, groups) : [];
  const md = x?.doc ?? doc, mids = x?.ids ?? ids;
  const lost = dropped.filter((g) => g.count !== null && g.count !== 1).length;
  // (past 999 of the structure's own atoms or bonds toMolfile writes V3000 and says why: never for
  // the bonds of the rest of the drawing, which would make a V3000 molfile with no reason given,
  // and so an RXN V2000 file holding it; review of #1353)
  // (the chiral flags from the drawing, which the drawn-out copy has no shapes for)
  const ex = toMolfile(md, mids, name, { ...o, ...(o.species ? { species: speciesDrawnOut(o.species, x) } : {}), files: true, ...(x ? { flagOwners: o.flagOwners ?? flagOwners(doc), drawing: o.drawing ?? doc, held: x.held } : {}), ...(reps.length ? { repeats: reps } : {}) });
  const out = x ? { ...ex, map: ex.map.map((id) => (x.copies.has(id) ? -1 : id)) } : ex;
  const letters = dropped.filter((g) => g.count === null).length, nested = x?.drawn.filter((d) => d.nested).length ?? 0;
  // (the title line holds 80 characters: a longer name is written shortened, and the save says so)
  return { ...out, ...(lost ? { repeatsDropped: lost } : {}), ...(letters ? { unitLabelsDropped: letters } : {}), ...(nested ? { repeatsDrawnOut: nested } : {}), ...(titleCut(name) ? { titleCut: true } : {}) };
}

/**
 * The molfile every SMILES export makes (Copy as SMILES, the command line's and MCP server's
 * SMILES, a SMILES list): the engine's molfile with the atom-atom map numbers and the drawn and/or
 * stereo groups, so the SMILES keeps them ([CH3:1], and CXSMILES |&1:…| from the engine).
 * `drawing`: the drawing, when `doc` is a copy of a structure of it with its numbered repeat groups
 * drawn out (expandNumbered): the copy has no shapes, so its Rac or Rel flag is the drawing's.
 * `flags`: each structure's chiral flag, for a copy of ligands that share one (readAsIn).
 */
export function smilesMolfile(doc: Doc, atomIds: Iterable<number>, species?: MolfileOptions['species'], drawing?: Doc, held?: Held, flags?: Map<number, Shape>): MolExport {
  return drawnOutMolfile(doc, atomIds, { ...(held ? { held } : {}), ...(flags ? { flagOwners: flags } : {}), ...(species?.length ? { species } : {}), maps: true, enhanced: true, ...(drawing ? { flagOwners: flagOwners(drawing), drawing } : {}) });
}

/**
 * The chemistry engine's molfile of a structure with each numbered repeat group drawn out
 * (expandNumbered), as the Analysis panel weighs it: a SMILES, a formula or a weight can't hold
 * brackets, so CH3–[CH2]4–CH3 is hexane there, never the propane its drawn atoms alone are. A copy
 * made for a unit is −1 in `map` (not in the drawing); `repeatLeft` says a numbered group could
 * not be drawn out, so the molfile has one unit of it (a caller says so rather than give one unit's
 * SMILES or formula). A polymer's n is a repeat unit, kept as it is. `groups`: every repeat group
 * in the drawing, to look them up once for many structures.
 */
export function drawnOutMolfile(doc: Doc, atomIds: Iterable<number>, opts: MolfileOptions = {}, groupsIn: readonly RepeatGroup[] = visibleRepeatGroups(doc)): MolExport {
  // (brackets marked ‡, • or with a charge repeat nothing: they are no part of what is drawn out)
  const given = [...atomIds], alone = opts.held ? null : withoutAcceptors(doc, new Set(given), opts.flagOwners);
  // (its brackets looked for again: a metal between them was one of a group's atoms)
  if (alone) return drawnOutMolfile(alone.doc, alone.ids, { ...opts, held: alone.held, flagOwners: alone.owners, drawing: opts.drawing ?? doc }, groupsIn.length ? visibleRepeatGroups(alone.doc) : groupsIn);
  const groups = withoutStrays(doc, withoutIons(groupsIn));
  if (!groups.length) return toMolfile(doc, given, '', opts);
  const ids = withHydrogensReadBy(doc, given, groups);
  const x = expandNumbered(doc, ids, groups, undefined, opts.species, opts.held);
  const mine = new Set(ids);
  const left = (x ? x.left : groups.filter((g) => g.inner.some((id) => mine.has(id)))).some((g) => g.count !== null && g.count !== 1);
  // (the chiral flags from the drawing, which the drawn-out copy has no shapes for)
  const ex = x ? toMolfile(x.doc, x.ids, '', { ...opts, ...(opts.species ? { species: speciesDrawnOut(opts.species, x) } : {}), flagOwners: opts.flagOwners ?? flagOwners(doc), drawing: opts.drawing ?? doc, held: x.held }) : toMolfile(doc, ids, '', opts);
  return { ...ex, ...(x ? { map: ex.map.map((id) => (x.copies.has(id) ? -1 : id)) } : {}), ...(left ? { repeatLeft: true } : {}), ...(groups.some((g) => g.count === null && unitOf(g, mine)) ? { polymer: true } : {}) };
}

/**
 * What holds a hapto complex together, which the engine's molfile leaves out (η⁵-Cp, η³-allyl: its
 * bonds to a ring's middle aren't written, the ring and the metal being ions to the engine): each
 * metal joined to every member of each ring it is bonded to through the ring's middle, as pairs of
 * molfile atom indexes, so mass fragments keep a ring with its metal. (A hapto bond isn't broken
 * there: the pieces would carry the engine's ionic form's charges, Cp⁻ and CpFe⁺, which aren't drawn.)
 */
export function haptoJoins(doc: Doc, ex: Pick<MolExport, 'map'>): [number, number][] {
  if (!doc.centresOf.size) return [];
  const index = new Map<number, number>();
  ex.map.forEach((id, i) => { if (id >= 0) index.set(id, i); });
  const joins: [number, number][] = [];
  for (const c of doc.atoms.values()) {
    if (!c.multi || c.variable) continue;
    const members = c.multi.map((m) => index.get(m)).filter((i): i is number => i !== undefined);
    if (members.length !== c.multi.length) continue;
    for (const bid of doc.adj.get(c.id) ?? []) {
      const b = doc.bonds.get(bid)!;
      const metal = index.get(b.a1 === c.id ? b.a2 : b.a1);
      if (metal === undefined) continue;
      for (const m of members) joins.push([metal, m]);
    }
  }
  return joins;
}

/** Whether a metal is a main-group one: groups 1, 2 and 13 on. */
const isMainGroup = (z: number): boolean => { const p = tablePosition(z); return !!p && (p.col < 3 || p.col > 12); };
/** The elements the chemistry engine gives no fourth bond as a dative one. */
const ATE = GROUP_13;

/** The most atoms labels are written out to in one molfile; a label past that is written as one that isn't read. */
const MOST_WRITTEN = 100_000;
/** The longest label still read once there is no room for a long one's atoms. */
const SHORT_LABEL = 12;

/** The most atoms a group on a C=C is compared over for eitherDoubles' two-of-one-group test. */
const MAX_TWIN = 200;
/**
 * Which double bonds of a label's or text box's atoms are written "cis or trans" (3): a chain
 * C=C, C=N, N=N or P=P with something besides hydrogen on each end, not in a ring, not cumulated, and
 * without two of the same end group on one end (CH=CMe2). `outer` counts each atom's bonds to the
 * rest of the structure (none for a text box); the label's own bonds are added here. `only`: just these bonds are asked about, none of them in a ring.
 */
export function eitherDoubles(g: MiniGraph, outer: readonly number[], smallRing = Infinity, only?: ReadonlySet<number>): boolean[] {
  const deg = [...outer];
  const doubles = g.atoms.map(() => 0);
  for (const gb of g.bonds) { deg[gb.a]++; deg[gb.b]++; if (gb.order === 2) { doubles[gb.a]++; doubles[gb.b]++; } }
  // (a C=C, C=N or N=N, or a diphosphene's P=P and the like, not an ylide's P=C, with something besides hydrogen on each end; not cumulated, N=C=O or N3)
  const ends = (k: number) => deg[k] >= 2 && (g.atoms[k].hCount ?? 0) <= 1 && doubles[k] === 1 && ([5, 6, 7, 14].includes(g.atoms[k].z) || ([15, 33].includes(g.atoms[k].z) && deg[k] === 2));
  // (a ring only where the group has one: a tree, or each piece of a salt that is one, has one atom more than bonds)
  const adjG = g.atoms.map(() => [] as number[]);
  g.bonds.forEach((gb, i) => { adjG[gb.a].push(i); adjG[gb.b].push(i); });
  let count = 0;
  const pieces = (): number => {
    if (count) return count;
    const seen = new Set<number>();
    g.atoms.forEach((_, k) => {
      if (seen.has(k)) return;
      count++;
      seen.add(k);
      const stack = [k];
      while (stack.length) { const x = stack.pop()!; for (const i of adjG[x]) { const o = g.bonds[i], y = o.a === x ? o.b : o.a; if (!seen.has(y)) { seen.add(y); stack.push(y); } } }
    });
    return count;
  };
  // (a ring: a label's ring is laid out, so its C=C keeps the cis the layout gives it. A text box's
  // atoms are given made-up places, so there only a ring of fewer than `smallRing` atoms, whose C=C
  // has no cis or trans, counts: one in COD or cyclooctene could be either)
  const inRing = (gb: { a: number; b: number }) => {
    if (g.bonds.length === g.atoms.length - pieces()) return false;
    const dist = new Map([[gb.a, 0]]), queue = [gb.a];
    for (let q = 0; q < queue.length; q++) {
      const x = queue[q];
      if (dist.get(x)! >= smallRing - 2) break;
      for (const i of adjG[x]) {
        const o = g.bonds[i];
        if (o === gb) continue;
        const y = o.a === x ? o.b : o.a;
        if (dist.has(y)) continue;
        if (y === gb.b) return true;
        dist.set(y, dist.get(x)! + 1);
        queue.push(y);
      }
    }
    return false;
  };
  // (and not where one end holds two of the same end group, the CMe2 of CH=CMe2, or of a larger
  // one, CH=CEt2, CH=CPh2, CH=C(OMe)2: there is no cis or trans to it. Each group is compared as
  // the tree of its atoms read out from the C=C's atom, a ring's atoms met again cut where met; a
  // group with a bond to the rest of the structure, or bigger than MAX_TWIN atoms, is no twin)
  const atomKey = (n: number): string | null => {
    const a = g.atoms[n];
    // (R groups and other generic atoms are the same group only when both have the same name)
    if (a.dummy && a.generic === undefined) return null;
    // (its hydrogens, written or else by the valence rule: Et's CH2 and a CH2 typed read alike)
    const h = a.hCount ?? (a.dummy || !hasImplicitH(a.z) ? 0 : implicitHydrogens(a.z, valenceOfBonds(adjG[n].map((i) => g.bonds[i].order), a.z, a.charge ?? 0), a.charge ?? 0));
    return `${a.dummy ? 'R' + a.generic : a.z}h${h}q${a.charge ?? 0}i${a.iso ?? 0}`;
  };
  const branchKey = (root: number, from: number): string | null => {
    let size = 0;
    const walk = (n: number, path: Set<number>): string | null => {
      if (++size > MAX_TWIN || deg[n] - adjG[n].length > 0) return null;
      const own = atomKey(n);
      if (own === null) return null;
      const kids: string[] = [];
      for (const i of adjG[n]) {
        const o = g.bonds[i], y = o.a === n ? o.b : o.a;
        if (y === from && n === root) continue;
        if (path.has(y)) { kids.push(`${o.order}~`); continue; }
        path.add(y);
        const k = walk(y, path);
        path.delete(y);
        if (k === null) return null;
        kids.push(`${o.order}(${k})`);
      }
      return own + '[' + kids.sort().join(',') + ']';
    };
    return walk(root, new Set([from, root]));
  };
  const twin = (k: number, other: number): boolean => {
    const subs = adjG[k].map((i) => g.bonds[i]).filter((o) => o.a !== other && o.b !== other);
    // (the C=C's atom with a bond to the rest of the structure besides its two groups: not two of one group)
    if (subs.length !== 2 || deg[k] - adjG[k].length > 0 || subs[0].order !== subs[1].order) return false;
    const [p, r] = subs.map((o) => branchKey(o.a === k ? o.b : o.a, k));
    return p !== null && p === r;
  };
  return g.bonds.map((gb, i) => (!only || only.has(i)) && gb.order === 2 && ends(gb.a) && ends(gb.b) && (!!only || !inRing(gb)) && !twin(gb.a, gb.b) && !twin(gb.b, gb.a));
}

/** An η-bonded ligand's bonds as toMolfile writes them out, by bond, and the carbon (or other atom) it writes as the anion. */
export interface HapticReading { kekule: ReadonlyMap<number, number>; charged: ReadonlyMap<number, number> }
const hapticReadings = new WeakMap<Doc, { version: number; restores: number; of: Map<number, HapticReading> }>();

/**
 * How toMolfile reads the odd π-systems bonded to a metal through their middles in an atom's
 * structure (an η⁵-Cp, an η³-allyl), however their bonds are drawn, for a warning or tooltip about
 * one of their atoms. Null for an atom in none.
 */
export function hapticReading(doc: Doc, id: number): HapticReading | null {
  if (!doc.centresOf.get(id)?.length) return null;
  let kept = hapticReadings.get(doc);
  if (!kept || kept.version !== doc.version || kept.restores !== doc.restores) hapticReadings.set(doc, kept = { version: doc.version, restores: doc.restores, of: new Map() });
  const known = kept.of.get(id);
  if (known) return known;
  let read: HapticReading | null = null;
  const ids = doc.fragmentOf(id);
  toMolfile(doc, ids, '', { onHaptic: (r) => { read = r; } });
  if (read) for (const x of ids) kept.of.set(x, read);
  return read;
}

/**
 * Is an atom a metal that takes side-on contacts (H2, Si–H, C–H, an alkene) in a file: one of the d- or f-block, groups
 * 3 to 11? Zinc and the main-group metals are given hydrogens for a hapto bond that they don't have for partial bonds.
 */
function takesContacts(a: Atom | undefined): boolean {
  if (!a || !isMetalAtom(a)) return false;
  const at = tablePosition(metalZ(a));
  return !at || at.row > 7 || (at.col >= 3 && at.col <= 11);
}

/**
 * The element and charge of the atom a label's bonds meet, for how much its 1½ bonds take (valenceOfBonds): the S of SO2 and the P of POPh
 * in a circled ring make none of its double bonds. One with a + of its own, NMe⁺, does.
 */
function headOf(a: Atom): [number, number] {
  const head = atomLabelGraph(a, 2)?.atoms[0], charge = (a.charge ?? 0) + (head?.charge ?? 0);
  return !head || head.dummy || charge > 0 ? [6, 0] : [head.z, charge];
}

/** The wedged or hashed 1½ bond at the end of a biaryl's axis (an atom of one ring of multiple bonds single-bonded to one of another), or none. */
function axisWedge(doc: Doc, a: Atom): number | undefined {
  const bonds = (doc.adj.get(a.id) ?? []).map((bid) => doc.bonds.get(bid)!);
  if (a.label || bonds.length !== 3) return undefined;
  const shown = (b: Bond) => b.order === 1.5 && (stereoSense(b) === 'up' || stereoSense(b) === 'down');
  // (at the axis's own atom, or a bold or hashed bond read from its other end, or the bond after it, from the ortho atom on: tilt in axial.ts)
  const wedge = bonds.find((b) => shown(b) && stereoAnchor(doc, b) === a.id) ?? bonds.find(shown)
    ?? bonds.filter((b) => b.order === 1.5).flatMap((b) => { const o = b.a1 === a.id ? b.a2 : b.a1; return (doc.adj.get(o) ?? []).map((bid) => doc.bonds.get(bid)!).filter((n) => n !== b && shown(n) && stereoAnchor(doc, n) === o); })[0];
  const axis = wedge && bonds.find((b) => b.order === 1 && !stereoSense(b)), far = axis && (axis.a1 === a.id ? axis.a2 : axis.a1);
  if (!far || ringsThroughBond(doc, axis.id).length) return undefined;
  const end = doc.atoms.get(far)!;
  const others = (doc.adj.get(far) ?? []).filter((bid) => bid !== axis.id).map((bid) => doc.bonds.get(bid)!);
  // (or a nitrogen with its pair in a double bond beside it, an N-arylpyrrole's, a lactam's or an anilide's: flat too, as flatN in axial.ts has it)
  const flat = (at: number) => [6, 7].includes(doc.atoms.get(at)!.z) && (doc.adj.get(at) ?? []).some((bid) => { const o = doc.bonds.get(bid)!.order; return o === 2 || o === 1.5; });
  const bonded = doc.degree(far), hydrogens = end.z !== 7 || bonded !== 2 ? 0 : end.label ? labelHydrogens(end.label, 7) ?? 0 : implicitHydrogens(7, doc.valenceSum(far), 0);
  if (end.z === 7 && !end.charge && bonded + hydrogens === 3 && others.every((b) => b.order === 1) && others.some((b) => flat(b.a1 === far ? b.a2 : b.a1))) return wedge.id;
  return bonded === 3 && others.some((b) => b.order === 1.5 || b.order === 2) && others.every((b) => ringsThroughBond(doc, b.id).length) ? wedge.id : undefined;
}

/** The bonds of an atom's three whose wedge or hash reads as drawn, its other two and its lone pair or hydrogen behind: all of them, or the two beside a gap of half a turn or more. */
function besideGap(atoms: readonly MAtom[], k: number, three: readonly MBond[]): MBond[] {
  const angle = (b: MBond) => { const o = atoms[b.a === k ? b.b : b.a]; return Math.atan2(o.y - atoms[k].y, o.x - atoms[k].x); };
  const round = [...three].sort((p, q) => angle(p) - angle(q));
  let wide = 0, gap = -1;
  for (let i = 0; i < 3; i++) {
    // (two bonds drawn one over the other leave no gap between them, not the widest)
    const g = ((angle(round[(i + 1) % 3]) - angle(round[i])) + 2 * Math.PI) % (2 * Math.PI);
    if (g > gap) { gap = g; wide = i; }
  }
  // (a gap a degree short of half a turn is one to the engine)
  return gap >= Math.PI - 0.02 ? [round[wide], round[(wide + 1) % 3]] : round;
}

/** For each donor atom, the metal or boron it is `on`, and whether that is one of the groups its R and S are read by (`counted`): not one whose element the label doesn't say (M, MLn). */
export type Donors = Map<number, { on: number; counted: boolean }>;

/** A lone pair given as an ordinary bond with the charges it stands for (`by` 1), or that undone (−1). */
function shiftPair(atoms: MAtom[], from: number, to: number, by: 1 | -1): void {
  for (const [k, charge] of [[from, by], [to, -by]]) atoms[k] = { ...atoms[k], charge: atoms[k].charge + charge, ...(atoms[k].val !== undefined ? { val: atoms[k].val! + by } : {}) };
}

const CHALCOGENS: ReadonlySet<number> = new Set([16, 34, 52]);

/** Boron, and the elements beside the metals that take a lone pair: silicon, germanium, arsenic, antimony and tellurium. */
const METALLOIDS: ReadonlySet<number> = new Set([5, 14, 32, 33, 51, 52]);

/**
 * The one metal or boron that the donor atom `id` (written as atom `k`) is on: the drawn atom, the one written, whether its element is known, and the bond as written, if it is (`left`: dative
 * ones that are not; `lines`: those written as dative). Null for none, for two, and for a pair given to anything else (P→N, P→O).
 */
function acceptorWritten(doc: Doc, id: number, k: number, atoms: MAtom[], genericAt: [number, string][], bonds: readonly MBond[], left: readonly Bond[], lines: readonly MBond[], attach: ReadonlyMap<number, number>, written: ReadonlyMap<number, unknown>, onAtom: (id: number, b: Bond) => boolean): { id: number; to: number; known: boolean; line?: MBond } | null {
  const far = (b: Bond) => (b.a1 === id ? b.a2 : b.a1);
  const metals = (doc.adj.get(id) ?? []).filter((bid) => { const b = doc.bonds.get(bid)!; return onAtom(id, b) && isMetalAtom(doc.atoms.get(far(b))); }).length;
  if (metals > 1) return null;
  if (!left.length && !lines.length && atoms[k].charge > (doc.atoms.get(id)!.charge || 0)) {
    // (a plain bond to aluminum or the like is written with the charges already, P⁺–Al⁻)
    const pairs = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => written.has(b.id) && b.order === 1 && onAtom(id, b) && isMetalAtom(doc.atoms.get(far(b))));
    const to = pairs.length === 1 ? attach.get(far(pairs[0])) : undefined, line = to === undefined ? undefined : bonds.find((x) => x.order === 1 && ((x.a === k && x.b === to) || (x.b === k && x.a === to)));
    return line && atoms[to!].charge < 0 ? { id: far(pairs[0]), to: to!, known: true, line } : null;
  }
  if (left.length + lines.length !== 1) return null;
  // (one with no lone pair to give, the P of PF6 or the S of SO3 drawn on a metal, is no donor)
  let used = 0;
  for (const x of bonds) if ((x.a === k || x.b === k) && x.order !== 9 && x.order !== 10) used += x.order === 4 ? 1.5 : x.order;
  if (used > (CHALCOGENS.has(elementNumber(atoms[k].sym) ?? 0) ? 4 : 3)) return null;
  const line = lines[0], b = line ? (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).find((x) => written.has(x.id) && onAtom(id, x) && attach.get(far(x)) === line.b) : left[0];
  if (!b || (line && line.a !== k)) return null;
  const m = doc.atoms.get(far(b))!, to = attach.get(m.id);
  // (a borane on a phosphide that a metal holds too: two, of which neither is counted)
  if (metals && !isMetalAtom(m)) return null;
  if (to === undefined || (!line && b.a1 !== id && !isMetalAtom(m))) return null;
  // (a metal in brackets, [Pd], ranks as that metal, whatever else is on it)
  const at = atoms[to].sym === GENERIC_STAND_IN ? genericAt.findIndex(([i]) => i === to) : -1;
  if (at >= 0 && genericAt[at][1] === m.label?.trim() && isMetal(metalZ(m))) { atoms[to] = { ...atoms[to], sym: SYMBOLS[metalZ(m)] }; genericAt.splice(at, 1); }
  const z = elementNumber(atoms[to].sym) ?? 0, known = isMetal(z) || METALLOIDS.has(z);
  return known || (atoms[to].sym === GENERIC_STAND_IN && isMetalAtom(m)) ? { id: m.id, to, known, ...(line ? { line } : {}) } : null;
}

/**
 * The engine gets a phosphine, a sulfoxide or the like without its dative bond, and would guess from the three bonds left where
 * the lone pair is: with the metal across from the wedge, on the wrong side. The wedges are drawn with four bonds, so they are
 * read with all four here, and written as the one wedge or hash on the three that means the same.
 * `counted` (for R and S): the metal is a group of its own, so the bond is written, as a plain one to a metal is; or, `free`, it is not and neither is written.
 * `held`: where the metal of a ligand taken without it stood. `whole`: a dative bond that is drawn is written too (a file).
 */
function marksWithoutAcceptor(doc: Doc, ids: readonly number[], inSet: ReadonlySet<number>, atoms: MAtom[], bonds: MBond[], attach: ReadonlyMap<number, number>, written: ReadonlyMap<number, unknown>, moved: (id: number) => boolean, onAtom: (id: number, b: Bond) => boolean, held: Held | undefined, whole: boolean, unsaid: (id: number, bid?: number) => boolean, counted?: { free: boolean | number; donors: Donors; generic: [number, string][] }): void {
  const given: { k: number; toward: { x: number; y: number }; mark?: number }[] = [], at = new Map<number, MBond[]>();
  // (each atom's dative bonds as written, found once)
  const lines = new Map<number, MBond[]>();
  if (counted) for (const x of bonds) if (x.order === 9 && !x.endpts) for (const k of [x.a, x.b]) { const l = lines.get(k); if (l) l.push(x); else lines.set(k, [x]); }
  for (const id of ids) {
    // (by the element written, not the drawn atom's: a PMe read from a file can be on a carbon)
    const k = attach.get(id), toward = held?.get(id);
    if (k === undefined || !PYRAMIDAL.has(elementNumber(atoms[k].sym) ?? 0)) continue;
    if (toward) {
      // (of the ligand alone: where the metal is drawn, unless the ligand is a chair laid out flat)
      if (moved(id)) continue;
      given.push({ k, toward: { x: toward.x, y: -toward.y }, mark: unsaid(id) ? undefined : toward.mark });
    } else {
      if (whole) continue;
      // (not one from another atom of its label, the O of S(O))
      const left = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => b.display === 'dative' && !written.has(b.id) && onAtom(id, b));
      if (counted) {
        const on = acceptorWritten(doc, id, k, atoms, counted.generic, bonds, left, lines.get(k) ?? [], attach, written, onAtom);
        if (on) {
          counted.donors.set(id, { on: on.id, counted: on.known });
          if (on.known && (typeof counted.free === 'number' ? counted.free !== on.id : !counted.free)) {
            // (as an ordinary bond with the charges it stands for, P⁺–B⁻: the engine counts a dative one to BF3 or AlCl3 as a bond too many and reads nothing, and gives no R or S to an arsenic with one)
            const line = on.line ?? { a: k, b: on.to, order: 9, stereo: 0 };
            if (!on.line) bonds.push(line);
            if (line.order === 9) { line.order = 1; shiftPair(atoms, k, on.to, 1); }
            continue;
          }
          if (on.line) {
            bonds.splice(bonds.indexOf(on.line), 1);
            if (on.line.order !== 9) shiftPair(atoms, k, on.to, -1);
            if (moved(id)) continue;
            given.push({ k, toward: { x: atoms[on.to].x - atoms[k].x, y: atoms[on.to].y - atoms[k].y }, ...(on.line.a === k && on.line.stereo ? { mark: on.line.stereo } : {}) });
            at.set(k, []);
            continue;
          }
        }
      }
      const b = left[0];
      if (left.length !== 1 || (b.a1 !== id && !isMetalAtom(doc.atoms.get(b.a1)))) continue;
      const a = doc.atoms.get(id)!, m = doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!, to = inSet.has(m.id) ? attach.get(m.id) : undefined;
      if (to === undefined && moved(id)) continue;
      given.push({ k, toward: to === undefined ? { x: m.x - a.x, y: a.y - m.y } : { x: atoms[to].x - atoms[k].x, y: atoms[to].y - atoms[k].y }, ...(unsaid(id, b.id) ? {} : markAt(doc, id, b)) });
    }
    at.set(k, []);
  }
  if (!given.length) return;
  for (const b of bonds) { at.get(b.a)?.push(b); at.get(b.b)?.push(b); }
  for (const { k, toward, mark } of given) {
    const mine = at.get(k)!, marks = mine.filter((b) => b.a === k && b.stereo);
    // (an S→O is one of the three, as an S=O is; so is no bond to a metal)
    if (mine.length !== 3 || mine.some((b) => (b.order > 3 && !(b.order === 9 && b.a === k && !isMetal(elementNumber(atoms[b.b].sym) ?? 0))) || b.endpts) || !(marks.length || mark === 1 || mark === 6) || marks.some((b) => b.stereo !== 1 && b.stereo !== 6)) continue;
    const unit = ({ x, y }: { x: number; y: number }) => { const l = Math.hypot(x, y); return { x: x / l, y: y / l }; };
    const way = (j: number) => unit({ x: atoms[j].x - atoms[k].x, y: atoms[j].y - atoms[k].y });
    const metal = unit(toward), may = besideGap(atoms, k, mine);
    // (each mark alone: up, the other three go round it as they are drawn; the three bonds in the order they go round, seen from the front)
    const angle = (b: MBond) => { const v = way(b.a === k ? b.b : b.a); return Math.atan2(v.y, v.x); };
    const round = [...mine].sort((p, q) => angle(p) - angle(q));
    const senses = marks.map((m) => {
      const i = round.indexOf(m), [p, q] = [1, 2].map((n) => { const b = round[(i + n) % 3]; return way(b.a === k ? b.b : b.a); });
      const turn = (q.x - p.x) * (metal.y - p.y) - (q.y - p.y) * (metal.x - p.x);
      return !(Math.abs(turn) > 1e-6) ? 0 : Math.sign(turn) * (m.stereo === 1 ? 1 : -1);
    });
    // (one on the metal's own bond: that up, the three go round it as they are drawn, as they do with the lone pair in its place toward the front)
    if (mark) senses.push(mark === 1 ? -1 : mark === 6 ? 1 : 0);
    // (marks that say different things, a wedge across from a hash, stay as they are drawn)
    // (but with the metal's bond left out, one that it contradicts says nothing either)
    if (mark && senses.some((x) => x && x !== senses[0])) for (const m of marks) m.stereo = 0;
    if (!senses[0] || senses.some((x) => x !== senses[0])) continue;
    // (one to a hydrogen last: the engine takes that off, with its mark)
    const free = may.filter((b) => b.order === 1 && (b.a === k || !b.stereo)), pick = free.find((b) => atoms[b.a === k ? b.b : b.a].sym !== 'H') ?? free[0];
    if (!pick) continue;
    for (const m of marks) m.stereo = 0;
    if (pick.b === k) [pick.a, pick.b] = [k, pick.a];
    pick.stereo = senses[0] > 0 ? 1 : 6;
  }
}

/**
 * The atoms joined to one another that a metal has a partial bond to each of, two or more, and those bonds. Of three or
 * more, none is a hydrogen: an alkene and a C–H beside it are two contacts, and one hapto bond from all three would
 * count its electrons wrong. Those are left out, as other partial bonds are. `endOf`: the written atom a bond meets.
 */
function partialContacts(doc: Doc, metal: number, written: { has(id: number): boolean }, endOf: (id: number, b: Bond) => number): { atoms: number[]; lines: number[] }[] {
  const lines = new Map<number, number>();
  for (const bid of doc.adj.get(metal) ?? []) {
    const b = doc.bonds.get(bid)!, o = b.a1 === metal ? b.a2 : b.a1, a = doc.atoms.get(o);
    if (b.order === PARTIAL && b.display !== 'dative' && b.display !== 'hydrogen' && b.display !== 'ionic' && a && !a.multi && !isMetalAtom(a) && written.has(o)) lines.set(o, bid);
  }
  const out: { atoms: number[]; lines: number[] }[] = [], seen = new Set<number>();
  for (const start of lines.keys()) {
    if (seen.has(start)) continue;
    seen.add(start);
    const held = [start];
    for (const id of held) for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!, o = b.a1 === id ? b.a2 : b.a1;
      if (outsideValence(b) || !lines.has(o) || seen.has(o)) continue;
      // (a label's bond to the other may be at another of its atoms than the metal's line meets, the Si of CH2SiMe2 and its C: not bonded)
      if (![id, o].every((m) => endOf(m, b) === endOf(m, doc.bonds.get(lines.get(m)!)!))) continue;
      seen.add(o);
      held.push(o);
    }
    if (held.length === 2 || (held.length > 2 && !held.some((id) => doc.atoms.get(id)!.z === 1))) out.push({ atoms: held, lines: held.map((id) => lines.get(id)!) });
  }
  return out;
}

export function toMolfile(doc: Doc, atomIds: Iterable<number>, name = '', opts: MolfileOptions = {}): MolExport {
  /** Whether an atom has no bonds that take its valence: none but ionic, hydrogen, dative and partial ones. */
  const onItsOwn = (id: number): boolean => (doc.adj.get(id) ?? []).every((b) => outsideValence(doc.bonds.get(b)!));
  if (!opts.held) {
    const given = new Set(atomIds), alone = withoutAcceptors(doc, given, opts.flagOwners);
    if (alone) return toMolfile(alone.doc, alone.ids, name, { ...opts, held: alone.held, flagOwners: alone.owners, drawing: opts.drawing ?? doc });
    atomIds = given;
  }
  // a ring's middle, where a metal is bonded (η⁵), is not an atom: it and its bonds are left out
  const ids = [...atomIds].filter((id) => doc.atoms.has(id) && !doc.atoms.get(id)!.multi);
  const inSet = new Set(ids);
  // (a stereocentre's hydrogen that it is read by, left out of the atoms given: written too)
  for (const h of hydrogensReadBy(doc, inSet)) { ids.push(h); inSet.add(h); }
  // rings drawn as chairs or boats show their stereo by their shape: the engine is shown them flat, with wedges
  const stand = flatStandIn(doc, inSet);
  const L = doc.style.bondLength || 14.4;
  const atoms: MAtom[] = [];
  const bonds: MBond[] = [];
  const map: number[] = [];
  const attach = new Map<number, number>();
  // Labels written as their atoms: where each starts, so a bond's BeginAttach or EndAttach (the
  // character of the label it meets) picks its atom: F–CH2CH2–Cl has F and Cl on different carbons.
  const labelAt = new Map<number, { base: number; label: string; ext: number; read: number; n: number; kept?: MiniGraph; metal?: number }>();
  // (and where metals' lines to a label join it when not one at a time by their characters: metalEnds)
  const ends = new Map<number, { of: number; k: number; gives: boolean }>();
  // (an N2, O2 or CH2CH2 label between two atoms: the bond that meets a later atom of it, and which; labelBridge)
  const bridgeEnd = new Map<number, LabelBridge>();
  // (a lone compound or ion, by its label's atom, met only by hydrogen and ionic bonds)
  const aloneAt = new Map<number, MiniGraph>();
  // (the oxygens metals' lines meet on a label drawn out as an oxoanion, SeO4 2− on copper: oxoanionOxygens)
  const anionAt = new Map<number, number[]>();
  const endOf = (id: number, b: Bond): number => {
    const far = bridgeEnd.get(id);
    if (far?.second === b.id) return attach.get(id)! + far.at;
    // (a hydrogen or ionic bond to a lone cation, DBUH's: its N with the +)
    const whole = aloneAt.get(id);
    if (whole) return attach.get(id)! + contactAtom(doc.atoms.get(id)!.label!, whole, id === b.a1 ? b.beginAttach : b.endAttach);
    const L = labelAt.get(id);
    const e = !isMetalAtom(doc.atoms.get(id)) && ends.get(b.id);
    // (of the label that gives, not of a BF3 label at the bond's other end)
    if (e && e.of === id && L && e.k < L.n) return L.base + e.k;
    // (a contracted OAc between two metals, read by the group it keeps: the oxygen of that group)
    if (e && e.of === id && !L && carboxylateEnds(doc.atoms.get(id)!)) return attach.get(id)! + e.k;
    // (an oxide's arrow attached to no letter, from the N of Me2NCH2: oxideStart)
    if (L && id === b.a1 && !b.beginAttach && isOxideBond(doc, b)) return L.base + Math.min(oxideStart(doc, b), L.n - 1);
    const i = !L ? 0 : id === b.a1 ? b.beginAttach : id === b.a2 ? b.endAttach : 0;
    // (a lone pair drawn to a metal's label is the metal's wherever that is written, ClPd, [ClPd]+ or OTfAg, and whichever end the bond starts from; not one with a letter of its own, the N of Fe(CO)4CN, nor to a boron or aluminium, which its Cl gives one)
    if (!i && L?.metal !== undefined && (dative.has(b.id) || b.display === 'dative')) {
      const o = doc.atoms.get(b.a1 === id ? b.a2 : b.a1);
      if (o && !isMetalAtom(o) && !ATE.has(metalZ(o)) && (isMetalAtom(doc.atoms.get(id)) || (b.display === 'dative' && b.a2 === id))) return L.base + L.metal;
    }
    // (an oxoanion's coordination bond meets one of its oxygens, not the atom they all stand on, and
    // two metals on one sulfate take a charged oxygen each, in the order the bonds were drawn)
    const onO = i ? undefined : anionAt.get(id);
    // (an arrow drawn into it, from an N to the Mo of MoO4 2−, meets the metal; and only bonds that are written, to no character of their own, share the oxygens)
    const gives = (x: Bond): boolean => (x.display === 'dative' ? x.a1 === id : dative.has(x.id) || ateLater.has(x.id));
    if (onO?.length && gives(b)) {
      const metals = (doc.adj.get(id) ?? []).filter((bid) => { const x = doc.bonds.get(bid)!; return gives(x) && inSet.has(x.a1 === id ? x.a2 : x.a1) && !(x.a1 === id ? x.beginAttach : x.endAttach); }).sort((x, y) => x - y);
      return (L ? L.base : attach.get(id)!) + onO[Math.min(Math.max(0, metals.indexOf(b.id)), onO.length - 1)];
    }
    // (a dative bond from a label with other bonds, CHOH's to Pd: from its O, not the carbon those are on)
    const from = id === b.a1 && b.display === 'dative' ? arrowStart(doc, b) : 0;
    if (from && from < (L?.n ?? far?.graph.atoms.length ?? 1)) return attach.get(id)! + from;
    // (a dative bond takes none of the atom's valence, any other its order)
    const takes = dative.has(b.id) || ateLater.has(b.id) ? 0 : joinValence(b), toM = otherIsMetal(doc, b, id);
    // (in the label as it was read, without this bond)
    const k = L && i ? laterAtom(L.label, L.ext, L.read, i, takes, toM, L.kept) : null;
    return L && k !== null && k < L.n ? L.base + k : attach.get(id)!;
  };
  const unknown: string[] = [];
  // (wedges from a label with two different groups, which show no R or S: unsaidWedges)
  const noSides = new Set<number>();
  let wedgesUnsaid = 0;
  // (wedges from a label with three bonds that are left to the one that says the same alone: keptMark)
  const unsaid = new Set<number>();
  // (labels whose metal, taken off, had a wedge or hash that is left out so)
  const metalUnsaid = new Set<number>();
  // (wedges that say the other hand than the one to the metal)
  const against = new Set<number>();
  /** Double bonds to a label with nothing drawn on its other side, by their place in `bonds`. */
  const sideless: number[] = [];
  // (those of them with no wedge left at their atom that says the same: the reader is told)
  const lost = new Set<number>();
  const inLabel: number[] = [];
  const genericAt: [number, string][] = [];
  const first = opts.stereo && ids.length ? doc.atoms.get(ids[0])! : { x: 0, y: 0 };
  const generic = opts.stereo ? GENERIC_STAND_IN : '*';
  const files = !!opts.files;
  const aliases = opts.aliases || files;
  const sgroups: MSgroup[] = [];
  // the labels whose group has R/S or E/Z of its own (an abbreviation's SMILES with @ or / and \), written
  // once every bond is (not for the engine's R/S and E/Z labels of the drawing, which has none to show there)
  const stereoLabels: LabelAtoms[] = [];

  // Bonds to metals that are a lone pair or π-bond given to the metal (PPh3, a pyridine, the
  // second bond of a bridging Cl) go to the engine as dative bonds, which take no hydrogen off
  // the atom giving them; the rest (a methyl, a chloride) are ordinary bonds.
  const dative = new Set<number>();
  const toMetal = (id: number) => (doc.adj.get(id) ?? []).some((bid) => { const b = doc.bonds.get(bid)!; return isMetalAtom(doc.atoms.get(b.a1 === id ? b.a2 : b.a1)); });
  const metalBonds = (id: number) => (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!)
    .filter((b) => !outsideValence(b) && isMetalAtom(doc.atoms.get(b.a1 === id ? b.a2 : b.a1)));
  // a carbonyl ligand, drawn M–C≡O, is M←C⁻≡O⁺ to the engine
  const charged = new Map<number, number>();
  /** The metals written as the cation of an η-bonded ligand's anion. */
  const ofAnion = new Set<number>();
  // (a file shows the drawing as drawn: none of these charges and dative bonds for the engine)
  if (!files) for (const id of ids) {
    const c = metalCarbonyl(doc, doc.atoms.get(id)!);
    if (!c || !inSet.has(c.id)) continue;
    charged.set(id, 1);
    charged.set(c.id, -1);
    for (const b of metalBonds(c.id)) dative.add(b.id);
  }
  // the ligands drawn with a line from a metal to each of their atoms (Split Hapto Bond)
  const onLines = lineLigands(doc, ids, inSet);
  const onLine = new Set(onLines.flatMap((l) => l.atoms));
  // an N-heterocyclic carbene (a carbon with two N, bonded to the metal) gives it its lone pair
  const carbene = new Set<number>();
  // (in a file only one on an aluminum, gallium or indium with four bonds, IMes–AlCl3: written with the charges of the ate complex
  // below, as no reader takes a neutral aluminum with four)
  for (const id of ids) {
    const a = doc.atoms.get(id)!;
    if (a.z !== 6 || a.label || a.charge || a.radical || isMetalAtom(a) || charged.has(id) || onLine.has(id)) continue;
    const mb = metalBonds(id);
    if (mb.length !== 1) continue;
    const metal = doc.atoms.get(mb[0].a1 === id ? mb[0].a2 : mb[0].a1)!;
    if (files && (!ATE.has(metalZ(metal)) || !pairsWanted(doc, metal))) continue;
    const rest = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => b !== mb[0]);
    if (rest.length !== 2 || rest.some((b) => b.order !== 1 || doc.atoms.get(b.a1 === id ? b.a2 : b.a1)?.z !== 7)) continue;
    carbene.add(id);
    charged.set(id, 0);
    dative.add(mb[0].id);
  }
  // An odd π-system bonded through its middle (η⁵-Cp, η³-allyl) is an anion on a cation to the
  // engine: one of its carbons −1, the metal +1 (Cp⁻ Fe²⁺ Cp⁻ for ferrocene), so it reads as the
  // aromatic ring or allyl it is and the formula comes out right.
  const centres = new Set(ids.flatMap((id) => [...(doc.centresOf.get(id) ?? [])]));
  // (and one drawn with a line from the metal to each of its atoms: the lines are the same bond)
  const { kekule, anions, bareEnds, spokes } = haptoKekule(doc, centres, inSet, charged, false, !!opts.onHaptic, onLines);
  for (const bid of spokes) dative.add(bid);
  const hapticValence = new Map<number, number>();
  let ligandAtoms: Set<number> | undefined;
  for (const [anion, { valence, metal }] of anions) {
    // A file with hapto bonds shows the drawing as drawn, neutral and bonded through them (the
    // charges are the engine's only): the π-system written Kekulé, as for the engine, and the atom
    // that is the anion to the engine written with its valence (V3000 VAL=: 3 for a carbon, 2 for
    // an N, P, As or Sb, 1 for an O or S), so readers give it the hydrogens it has (the CH of C5H5, the CH2 of an allyl's
    // end, none on a pyrrolyl's N), not one more. (A neutral ring of aromatic bonds instead is one
    // RDKit, for one, can't read.) A file without them (`multicentres` false: Marvin, CML, KET)
    // keeps the engine's ionic form, Cp⁻ and Fe²⁺, which is whole without the bonds.
    // (as does one whose lines to the metal are ionic or partial, which no file has)
    const line = onLines.find((l) => l.metal === metal && l.lines.has(anion))?.lines.get(anion);
    const unwritten = !!line && outsideValence(line) && line.display !== 'dative' && line.display !== 'hydrogen';
    if (files && opts.multicentres !== false && !unwritten) hapticValence.set(anion, valence);
    else {
      charged.set(anion, -1);
      charged.set(metal, (charged.get(metal) ?? 0) + 1);
      ofAnion.add(metal);
    }
  }

  // (the bonds of the η⁵ rings and η³ chains written out above)
  const hapticWritten = new Set(kekule.keys());
  // (their orders as written, for a label on one of their atoms: shownValence)
  const hapticKekule = new Map(kekule);
  if (opts.onHaptic) {
    opts.onHaptic({ kekule: hapticKekule, charged });
    return { molblock: '', map: [], owners: [], unknownLabels: [], inLabel: [], bondAt: new Map(), generic: [], sgroups: [] };
  }
  // 1½ bonds where no aromatic ring can be (in no ring, or a ring with no Kekulé structure, such
  // as a pyranose from an old file) are single bonds, as ChemDraw draws them
  const bonds15: number[] = [];
  for (const id of ids) for (const bid of doc.adj.get(id) ?? []) { const b = doc.bonds.get(bid)!; if (b.order === 1.5 && inSet.has(b.a1) && inSet.has(b.a2) && !kekule.has(bid)) bonds15.push(bid); }
  // (the bonds of an η⁵ ring already written out above are left out of the ring systems, so a
  // benzo ring fused to an indenyl is taken on its own, not with the five-ring as one system of
  // nine carbons that has no Kekulé structure)
  if (bonds15.length) for (const bid of aromaticAsSingle(doc, bonds15, kekule)) kekule.set(bid, 1);
  // A charged atom in a ring of 1½ bonds (tropylium's C⁺, cyclopentadienide's C⁻) takes its
  // hydrogen from the double bonds it hasn't got, which aromatic bonds alone don't tell the
  // engine (it gives C⁺ with two aromatic bonds no H, and can't kekulize the ring): the ring is
  // written with alternating bonds instead, the charged atom left without a double bond. So is one
  // with a carbene in it (imidazol-2-ylidene), whose C has none either.
  const seen15 = new Set<number>();
  for (const id of ids) {
    const a = doc.atoms.get(id)!;
    // Write alternating bonds where a label or the ring rules specify which atom carries H.
    // Carbon labels can also use valence that would otherwise go to a ring double bond.
    const needsKekule = a.label
      ? !a.group && (a.z === 6 || labelHydrogens(a.label, 7) === 1 || labelHydrogens(a.label, 15) === 1 || metalOnNitrogen(a.label) || ((a.z === 7 || a.z === 15) && toMetal(id)))
      : a.charge || (a.z === 6 && a.radical === 'singlet') || ((a.z === 7 || a.z === 15) && (doc.hasRingNH(id) || toMetal(id)))
        // (an atom of a ring fused to an η⁵ ring written out above: the drawing's own NH test sees
        // the shared bond as 1½, so a fused pyrrole's N is written out here from the bonds as written)
        || (doc.adj.get(id) ?? []).some((bid) => hapticWritten.has(bid));
    // (a wedge on a 1½ bond at a biaryl's axis says which atropisomer it is, and only a single bond can carry it in a molfile)
    const axis = axisWedge(doc, a);
    if (charged.has(id) || !needsKekule && axis === undefined) continue;
    const start = (doc.adj.get(id) ?? []).filter((bid) => doc.bonds.get(bid)!.order === 1.5 && !kekule.has(bid) && !seen15.has(bid));
    if (!start.length) continue;
    const part = new Set<number>();
    const stack = [...start];
    while (stack.length) {
      const bid = stack.pop()!;
      const b = doc.bonds.get(bid)!;
      if (part.has(bid) || kekule.has(bid) || !inSet.has(b.a1) || !inSet.has(b.a2)) continue;
      part.add(bid);
      for (const at of [b.a1, b.a2]) for (const n of doc.adj.get(at) ?? []) if (doc.bonds.get(n)!.order === 1.5 && !part.has(n)) stack.push(n);
    }
    for (const bid of part) seen15.add(bid);
    // (strict: only an atom with room for one more bond takes a double bond, so a ring O is never
    // written trivalent and neutral; with no such pattern the ring's bonds stay aromatic, bond type
    // 4, which both V2000 and V3000 have: BIOVIA CTfile Formats 2020, bond block)
    const doubles = kekuleDoubles(doc, part, true, kekule);
    // (the wedged bond single, where that leaves the same atoms with no double bond: an azole's N–H stays where it is drawn)
    const held = new Set<number>(), bare = (x: ReadonlySet<number>) => [...ends15].filter((at) => !(doc.adj.get(at) ?? []).some((bid) => x.has(bid))).sort((p, q) => p - q).join();
    const ends15 = new Set([...part].flatMap((bid) => [doc.bonds.get(bid)!.a1, doc.bonds.get(bid)!.a2]));
    for (const at of ends15) { const w = axisWedge(doc, doc.atoms.get(at)!); if (w !== undefined && part.has(w)) held.add(w); }
    const others = held.size && doubles ? kekuleDoubles(doc, new Set([...part].filter((bid) => !held.has(bid))), true, { get: (bid: number) => (held.has(bid) ? 1 : kekule.get(bid)) }) : null;
    const write = others && doubles && bare(others) === bare(doubles) ? others : needsKekule ? doubles : null;
    if (write) for (const bid of part) kekule.set(bid, write.has(bid) ? 2 : 1);
    // (another of the ring's atoms may still ask for alternating bonds: an N–H, a charge)
    else if (!needsKekule) for (const bid of part) seen15.delete(bid);
  }
  // A metal's single line to a later atom of a label that is full with the label's own bonds and
  // hydrogens, the N of CH2NH2 on Pt, is that atom's lone pair given (labelJoinAt): a dative bond,
  // in a file too (a coordination bond there), so the label's first atom and the donor keep their
  // hydrogens. A metal's bond to any other later atom is that atom's, never its first atom's lone pair.
  const joinedLater = new Set<number>();
  // An N-oxide, sulfoxide or phosphine oxide drawn R3N→O is R3N⁺–O⁻ to the engine, one molecule (a file
  // keeps the coordination bond that is drawn)
  const oxides = new Set<number>();
  if (!files) for (const id of ids) for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid)!;
    if (b.a2 === id && inSet.has(b.a1) && isOxideBond(doc, b)) oxides.add(bid);
  }
  const outside = (b: Bond) => outsideValence(b) && !oxides.has(b.id);
  // (a file's bonds from a label that gives its lone pair, PPh3 or PhCH2OH on Pt)
  const fileDonor = new Set<number>();
  // (those of them written as an ordinary bond with the charges of an ate complex: N⁺–Al⁻)
  const ateLater = new Map<number, number>();
  /** The pairs labels bridging two metals give (bridgingPairs, and a carboxylate's: metalEnds), the carboxylates' in `between`. */
  const bridging = new Set<number>(), between: number[] = [];
  for (const id of ids) {
    const a = doc.atoms.get(id)!;
    if (!a.label || isMetalAtom(a)) continue;
    const own = metalEnds(doc, id);
    if (groupBeyondText(a) && !own.size) continue;
    const mb = metalBonds(id).filter((b) => !spokes.has(b.id));
    if (!mb.length && ![...own.keys()].some((bid) => !spokes.has(bid))) continue;
    // (a group with a bond at each end, NHCO: each line is its end's own bond, whatever character it is drawn to)
    if (labelBridge(doc, a)) continue;
    if (own.size) {
      // (the pair of a carboxylate between two metals: one to an aluminum with three bonds or fewer, this one counted, is no ate complex's)
      const bridge = own.size === 2 && !!carboxylateEnds(a);
      for (const [bid, e] of own) { ends.set(bid, { ...e, of: id }); joinedLater.add(bid); if (e.gives && !outsideValence(doc.bonds.get(bid)!)) { dative.add(bid); if (bridge) { bridging.add(bid); between.push(bid); } if (files) fileDonor.add(bid); } } // (one drawn as a dative bond is written as any other is: only its end changes)
      continue;
    }
    const ext = valenceOfBonds((doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b)).map((b) => kekule.get(b.id) ?? b.order), ...headOf(a));
    for (const b of mb) {
      const at = b.a1 === id ? b.beginAttach : b.endAttach;
      if (!at) continue;
      const j = labelJoinAt(a.label, ext, at, joinValence(b), true);
      if (j.gives) dative.add(b.id);
      if (j.k) joinedLater.add(b.id);
    }
  }
  // (pairs given to each metal so far, by the metal's id)
  const took = new Map<number, number>();
  // (those drawn as dative from a label to a main-group metal first, so no other label gives that metal its pair again)
  const drawnPairs = new Set<number>();
  if (!files) for (const id of inSet) {
    const d = doc.atoms.get(id)!;
    if (!d.label || d.group) continue;
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!;
      if (b.a1 !== id || b.display !== 'dative' || b.beginAttach || !inSet.has(b.a2)) continue;
      const m = doc.atoms.get(b.a2)!;
      if (!isMetalAtom(m) || !isMainGroup(metalZ(m)) || !metalBonds(id).some((x) => x.id !== bid)) continue;
      drawnPairs.add(bid);
      took.set(b.a2, (took.get(b.a2) ?? 0) + 1);
    }
  }
  // (a carboxylate's pair counts for what else bridges its metal: [Me2Al]2(OAc)(OMe) has one pair for each aluminum)
  for (const bid of between) { const b = doc.bonds.get(bid)!, m = ends.get(bid)!.of === b.a1 ? b.a2 : b.a1; took.set(m, (took.get(m) ?? 0) + 1); }
  // (a label with a wedged line to a metal first: it can give along its other lines only, so the rest go by it)
  const wedged = (id: number) => !!doc.atoms.get(id)!.label && metalBonds(id).some((b) => stereoSense({ ...b, ...stand?.bonds.get(b.id) }));
  const wedgedFirst = new Set([...ids].filter(wedged));
  for (const id of new Set([...wedgedFirst, ...ids])) {
    const a = doc.atoms.get(id)!;
    if (isMetalAtom(a) || charged.has(id)) continue;
    const mb = metalBonds(id).filter((b) => !spokes.has(b.id));
    if (!mb.length) continue;
    // (in a file too, a label's donor bond is a coordination bond, type 9: as an ordinary bond, a
    // reader gives PPh3's P or NH3's N one hydrogen more or less, and CO's carbon can't be read;
    // review of the #1300 fix. An unlabelled atom's bonds go to a file as drawn)
    // (an oxide's O typed as O is that atom)
    if (a.label && !(doc.adj.get(id) ?? []).some((bid) => oxides.has(bid) && doc.bonds.get(bid)!.a2 === id)) {
      // (a label whose first atom gives its lone pair, NH3 or PPh3 on a metal: the bonds that meet
      // that atom, by the rule the CDXML writer, the tooltip and Contract share, labelGivesPair: not a
      // label with a + charge of its own, nor in a file a wedged, hashed or wavy line; outside review of PR #1232)
      for (const b of mb) {
        if (joinedLater.has(b.id) || !labelGivesPair(doc, a, b, { files, kekule, look: { ...b, ...stand?.bonds.get(b.id) } })) continue;
        dative.add(b.id);
        if (files) fileDonor.add(b.id);
      }
      // (SPh, SH or PPh2 bridging two metals: an ordinary bond to one and its lone pair given to the other, as the drawn
      // atom's are, not a sulfur or phosphorus of a higher valence that takes a hydrogen)
      // (nor is one whose second line is drawn dative, as a file written here has it: the same to a main-group metal, whose
      // empty places the engine would fill with hydrogens)
      const lines = mb.filter((x) => !joinedLater.has(x.id) && !dative.has(x.id));
      if (lines.length) for (const bid of doc.adj.get(id) ?? []) {
        const b = doc.bonds.get(bid)!, m = doc.atoms.get(b.a2)!;
        if (b.display !== 'dative' || b.a1 !== id || b.beginAttach || !inSet.has(b.a2) || !isMetalAtom(m) || !isMainGroup(metalZ(m))) continue;
        if (files) { bridging.add(bid); continue; }
        dative.add(bid);
        bridging.add(bid);
        if (!drawnPairs.has(bid)) took.set(b.a2, (took.get(b.a2) ?? 0) + 1);
      }
      for (const b of bridgingPairs(doc, a, lines, (x) => ({ ...x, ...stand?.bonds.get(x.id) }), took, !files, ordinaryBridge(doc, a))) {
        const m = b.a1 === id ? b.a2 : b.a1;
        dative.add(b.id);
        bridging.add(b.id);
        took.set(m, (took.get(m) ?? 0) + 1);
        if (files) fileDonor.add(b.id);
      }
      continue;
    }
    if (files) {
      // (an S or P drawn without a label that bridges two metals, CH3–S between two Pd: the same as a label's, so the
      // file gives it no hydrogen the drawing doesn't have; every other atom's bonds go to a file as drawn)
      for (const b of bridgingPairs(doc, a, mb, (x) => ({ ...x, ...stand?.bonds.get(x.id) }), took, false, ordinaryBridge(doc, a))) {
        const m = b.a1 === id ? b.a2 : b.a1;
        dative.add(b.id);
        bridging.add(b.id);
        took.set(m, (took.get(m) ?? 0) + 1);
        fileDonor.add(b.id);
      }
      continue;
    }
    // as many as the atom's hydrogens were worked out with stay ordinary (see Doc.valenceSum)
    let own = 0;
    for (const bid of doc.adj.get(id) ?? []) { const b = doc.bonds.get(bid)!; if (!outsideValence(b) && !mb.includes(b) && !spokes.has(bid)) own += kekule.get(bid) ?? b.order; else if (oxides.has(bid) && b.a2 === id) own += 2; }
    let keep = doc.valenceSum(id) - own - radicalElectrons(a);
    // (a bridging atom's bond to boron, aluminum and the like is the one it gives, written below as
    // an ate complex, whichever order the bonds were drawn in: the Tebbe reagent's Cl keeps its
    // ordinary bond to Ti, mirrored or not; coordinators #795, from #393)
    // Among the rest: a double bond (Ti=O) before a single one; a metal that has already been given a
    // pair by another bridge before one that hasn't, so the pairs spread over the metals (Al2Cl6:
    // one bridging Cl gives to each Al, never both to one); then the lighter metal, so a chloride
    // bridging Ti and Zr writes the same whichever was drawn first (a labelled metal, LnTi, by the
    // metal its label starts with).
    const other = (b: Bond) => doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!;
    // (a labelled acceptor that starts with its metal, AlMe2 or GaCl2, by that metal, whatever its
    // atom's own element (a label read from a file sits on a carbon): an ate complex the same as the
    // metal drawn unlabelled; coordinators #1184, from #1173; and one with the metal last, Me2Al, by
    // the metal it is bonded by, coordinators #1289)
    // (not one with four bonds that has its pair already: from another bridge, or by its own − charge)
    const ate = (b: Bond) => ATE.has(metalZ(other(b))) && pairsWanted(doc, other(b), took) !== 0;
    const given = (b: Bond) => took.get(other(b).id) ?? 0;
    // (first of all the one settled with the carboxylates that bridge the same metals)
    const settled = ordinaryBridge(doc, a);
    const order = [...mb].sort((x, y) => Number(y === settled) - Number(x === settled) || Number(ate(x)) - Number(ate(y)) || y.order - x.order || given(y) - given(x) || metalZ(other(x)) - metalZ(other(y)));
    for (const b of order) {
      if (keep >= b.order) keep -= b.order;
      else { dative.add(b.id); took.set(other(b).id, given(b) + 1); }
    }
  }
  // Boron, aluminum, gallium and indium take no dative bond past their three bonds in the
  // engine: a pair given to one (the chloride bridging to the aluminum of the Tebbe reagent) is
  // written as an ordinary bond with the charges of an ate complex, Cl⁺–Al⁻
  // (a carboxylate's pair after the others: an aluminum with a THF and three more bonds has the THF's. Of two, by the kind of
  // metal the acetate has its bond to, not by which was drawn first)
  const acetates = new Set(between), kindOfOther = (bid: number) => { const own = ordinaryBridge(doc, doc.atoms.get(ends.get(bid)!.of)!); return own ? metalZ(doc.atoms.get(own.a1 === ends.get(bid)!.of ? own.a2 : own.a1)!) : 0; };
  for (const bid of [...[...dative].filter((x) => !acetates.has(x)), ...between.filter((x) => dative.has(x)).sort((p, q) => kindOfOther(p) - kindOfOther(q))]) {
    const b = doc.bonds.get(bid)!;
    if (spokes.has(bid)) continue; // (an η-bonded ligand's, left out for the engine)
    const donor = isMetalAtom(doc.atoms.get(b.a1)) ? b.a2 : b.a1;
    const acceptor = donor === b.a1 ? b.a2 : b.a1;
    const d = doc.atoms.get(donor)!;
    // (a labelled donor too, THF on AlCl3: its first atom, the one bonded, takes the + charge)
    // (not a file's label donor: as before, the file holds the bond as drawn, a coordination bond)
    if ((files && fileDonor.has(bid)) || !ATE.has(metalZ(doc.atoms.get(acceptor)!)) || isMetalAtom(d)) continue;
    // (nor a bridging SPh's to an aluminum with three bonds or fewer, this one counted: no fourth bond makes it an ate complex)
    // (nor one to an aluminum whose − charge is drawn, AlMe2−, with no pair to be given: a coordination bond, as Cl's is there)
    const wants = pairsWanted(doc, doc.atoms.get(acceptor)!);
    if (bridging.has(bid) && (wants === null || (charged.get(acceptor) ?? 0) <= -wants)) continue;
    dative.delete(bid);
    carbene.delete(donor); // (its pair is given: a C⁺ with three bonds, no carbene)
    // (a bond to a later atom of a label, the N of CH2NH2, gives its + charge to that atom, written with the
    // label's atoms below, not to the label's first atom, which the bond isn't at)
    // (nor does one to a label that is a whole molecule and would be read from its other end with a bond of its own, H2NCH2Ph from its Ph)
    // (nor to a peroxide, a disulfide and the like, whose first atom has a − of its own: M⁻–O–O⁻)
    const ion = ionOnMetal(doc, d);
    if (joinedLater.has(bid) || (d.label && !groupBeyondText(d) && joinedFromFarEnd(d.label)) || ion) ateLater.set(bid, donor);
    else charged.set(donor, (charged.get(donor) ?? 0) + 1);
    charged.set(acceptor, (charged.get(acceptor) ?? 0) - 1);
  }
  for (const bid of oxides) {
    const { a1, a2 } = doc.bonds.get(bid)!, from = doc.atoms.get(a1)!;
    // (from a label of several atoms, CH2NMe2 or NO: read as it is without the arrow, which takes none of its bonds, with
    // the + on the atom the arrow starts from)
    if (from.label && !from.group && (atomLabelGraph(from, 1)?.atoms.length ?? 0) > 1) ateLater.set(bid, a1);
    else charged.set(a1, (charged.get(a1) ?? 0) + 1);
    charged.set(a2, (charged.get(a2) ?? 0) - 1);
  }
  /**
   * Atoms and bonds with their hydrogens as written (a text box read as chemistry, or a label on
   * its own): written out as single and double bonds, and an atom shown without hydrogens it
   * would otherwise take is a radical or carbene (TEMPO's O, NO, a free NHC's carbon), its
   * valence fixed so the engine adds none (N on its own is N, not NH3). The first atom stands for
   * `owner` (-1: none, every atom is one the drawing doesn't have).
   */
  const pushWritten = (g: MiniGraph, x0: number, y0: number, owner: number, map0?: number, label?: string): void => {
    // (coordination bonds, from givenPairs for a file, take no valence: written as they are)
    const coord = g.bonds.filter((b) => b.order === 9);
    const kb = kekulize(coord.length ? { atoms: g.atoms, bonds: g.bonds.filter((b) => b.order !== 9) } : g);
    const base = atoms.length;
    const used = g.atoms.map(() => 0), isocyanides = isocyanidesOn(g);
    for (const b of kb) { used[b.a] += b.order === 1.5 ? 1.5 : b.order; used[b.b] += b.order === 1.5 ? 1.5 : b.order; }
    // (for a file, laid out at bond length; for the engine, spread a little so no two share a position)
    const marked = !opts.stereo && hasStereoMarks(g);
    const laid = files || marked ? layOutGroup(g, x0, y0, { x: 1, y: 0 }) : null;
    if (marked) stereoLabels.push({ base, g });
    if (files && label && owner >= 0 && asGroup(g, label, labelZ(g, doc.atoms.get(owner)?.z))) sgroups.push({ atoms: g.atoms.map((_, k) => base + k), label });
    g.atoms.forEach((ga, k) => {
      const missing = ga.hCount !== undefined && hasImplicitH(ga.z) ? implicitHydrogens(ga.z, used[k], ga.charge) - ga.hCount : 0;
      // (hydrogens written on an element the engine counts otherwise, PbH4 or SnH4: kept by its valence)
      const stated = missing <= 0 && !ga.dummy ? (used[k] ? undefined : haloniumValence(ga, ga.charge)) ?? statedValence(ga, used[k], ga.charge, kb.some((b) => b.order === 2 && (b.a === k || b.b === k)), isocyanides[k])
        // (an oxide's metal in a low state, Al2O or Mg2O, or the aluminum of CpAl+, which the engine fills with hydrogens; metalOxide)
        ?? (ga.hCount === 0 && (used[k] > 0 || (!ga.charge && g.atoms.length > 1)) && isMetal(ga.z) && !hasImplicitH(ga.z) ? Math.round(used[k]) : undefined) : undefined;
      const ang = k * 2.4, r = k === 0 ? 0 : 0.35 + 0.05 * k;
      const sym = ga.dummy ? generic : SYMBOLS[ga.z] || generic;
      atoms.push({
        sym, x: laid ? laid[k].x : x0 + r * Math.cos(ang), y: laid ? laid[k].y : y0 + r * Math.sin(ang), charge: ga.charge, iso: ga.iso ?? 0, rad: missing === 1 ? 2 : missing === 2 ? 1 : 0,
        ...(missing > 0 ? { val: Math.round(used[k]) + ga.hCount! } : stated !== undefined ? { val: stated } : {}), ...(k === 0 && map0 ? { map: map0 } : {}), ...(k > 0 && owner >= 0 ? { on: owner, ...(marked ? { own: owner } : {}) } : {}),
      });
      map.push(k === 0 ? owner : -1);
      if (owner < 0 || g.atoms.length > 1) inLabel.push(base + k);
    });
    // (positions are made up, so a chain double bond is written as either cis or trans, by the rule
    // the label path uses: not one in a ring, as a Kekulé benzene's, nor CH=CMe2's)
    const either = eitherDoubles({ atoms: g.atoms, bonds: kb }, g.atoms.map(() => 0), 8);
    kb.forEach((b, i) => bonds.push({ a: base + b.a, b: base + b.b, order: b.order === 1.5 ? 4 : b.order, stereo: either[i] ? 3 : 0 }));
    for (const b of coord) bonds.push({ a: base + b.a, b: base + b.b, order: 9, stereo: 0 });
  };
  /** For the engine, the bonds other than the ring's of an aluminum, magnesium, tin or like metal written as the cation of an η-bonded anion; undefined for any other atom. */
  const cationBonds = (id: number, a: Atom): number | undefined => {
    if (files || !ofAnion.has(id) || !STATED_H(a.z) || (hasImplicitH(a.z) && a.z !== 50)) return undefined;
    const own = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!)
      .filter((b) => !outsideValence(b) && !dative.has(b.id) && !doc.atoms.get(b.a1 === id ? b.a2 : b.a1)?.multi).map((b) => kekule.get(b.id) ?? b.order);
    return own.some((o) => o !== 1 && o !== 2 && o !== 3) ? undefined : own.reduce((t, o) => t + o, 0);
  };
  /** Room for one more label's or text box's atoms (MOST_WRITTEN); `full` once one had none. */
  const fits = (g: MiniGraph) => g.atoms.length < 2 || atoms.length + g.atoms.length <= MOST_WRITTEN;
  let full = false;
  for (const id of ids) {
    // (a charge the label's text says too, NH3+ with +1, is on the label's atoms already)
    const drawn = doc.atoms.get(id)!, a = labelOnMetal(doc, drawn);
    const at = stand?.moves.get(id) ?? a;
    const x = (at.x - first.x) / L, y = -(at.y - first.y) / L;
    let g: MiniGraph | null = null;
    // a label on its own, with no bonds (N, OMe, NH3 typed with the Text tool): what is written,
    // as a text box set to Chemical reads it, with no hydrogens the label doesn't show
    // (a label that keeps its own group from a file is written as that group, not as the label reads here)
    // (not a generic label, a lone Ar is the aryl group, not argon)
    // (past the most atoms a long label is not read at all, whichever way it would be: reading thousands of them takes as long as writing them)
    const long = !!a.label && (a.label.length > SHORT_LABEL || /\d{3}/.test(a.label)) && !a.group && !isGenericLabel(a.label);
    let left = long && full;
    const lone = !left && a.label && !isGenericLabel(a.label) && !isOwnName(a.label) && !a.group && !a.charge && !a.isotope && !a.radical && onContactsOnly(doc, id) ? readSpecies(a.label, { fragments: true }) ?? loneTritium(a.label) : null;
    // (beside a metal ion, on an ionic or hydrogen bond, only an ion with its charge typed, SO42−, or a listed compound, NH4Cl)
    if (lone && (!lone.expected || abbreviatedCation(a.label!, 'kind' in lone ? lone : null)) && (lone.written || !doc.adj.get(id)?.length || takesContact(a)) && !lone.graph.atoms.some((ga) => ga.dummy) && fits(lone.graph)) {
      attach.set(id, atoms.length);
      // (for a file, a metal with neutral ligands, Fe(CO)5, RhCl(COD), keeps them joined by
      // coordination bonds, as a bonded label's are; the engine's reading leaves them out)
      const whole = ((files || opts.coordination) && (lone.drawn ?? ligandsAsFiled(a.label!, lone.graph))) || lone.graph;
      aloneAt.set(id, whole);
      pushWritten(whole, x, y, id, opts.maps ? a.mapNo : undefined, a.label!);
      continue;
    }
    // (SO4 with a 2− beside it is sulfate, as typed with it)
    if (lone && !fits(lone.graph)) left = full = true;
    const ion = !left && a.label && a.charge && !isGenericLabel(a.label) && !a.group && !a.isotope && !a.radical && onContactsOnly(doc, id) ? (files || opts.coordination ? loneIonAsFiled : loneIon)(a.label, a.charge) : null;
    if (ion && !fits(ion)) left = full = true;
    if (ion && !left) {
      attach.set(id, atoms.length);
      aloneAt.set(id, ion);
      pushWritten(ion, x, y, id, opts.maps ? a.mapNo : undefined, a.label!);
      continue;
    }
    // (the bonds the label makes to the rest, dative ones left out)
    let own = 0, later = 0;
    // (the label's own charge is on the atoms of `g` already)
    let inGraph = false, swapped = false;
    const laterAt = new Map<number, number>();
    if (left) unknown.push(a.label!);
    else if (a.label) {
      // (nor an ate complex's bond to a later atom of this label, the O of CH2O on AlCl3: that atom's
      // lone pair given, read as for a dative bond, its + charge put on that atom below)
      // (nor a phosphine oxide's or sulfoxide's, OPMe3 or OSMe2 on AlCl3, whose O keeps its double bond and takes the +)
      const oxideOn = (b: Bond) => (charged.get(id) ?? 0) > 0 && !a.charge && !a.group && ATE.has(metalZ(doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!)) && startsWithOxide(a.label!);
      own = valenceOfBonds((doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outside(b) && !dative.has(b.id) && ateLater.get(b.id) !== id && !oxideOn(b)).map((b) => kekule.get(b.id) ?? b.order), ...headOf(a));
      // (a CO on a metal: carbon monoxide to the engine, and in a file M–C≡O as drawn, not a formyl group)
      const carbonyl = !a.group && isCarbonylLabel(a.label) && toMetal(id);
      // (a bond drawn to a later atom of the label, the =O at the P of C(O)P(CH3)2, is that atom's;
      // outside review of PR #1203)
      later = !groupBeyondText(a) && !carbonyl ? laterJoinValence(doc, id, a.label, own, (b) => !dative.has(b.id), laterAt) : 0;
      // (in a file, a CO whose bond to the metal is written as a coordination bond, as the engine's
      // M←C⁻≡O⁺: M←C≡O with a neutral O is refused by every reader; review of the #1300 fix. A CO
      // with a bond to another atom too is an acyl, M–C(=O)–R, its metal bond an ordinary one
      // (labelDonates): read from its text, C=O, in a file and for the engine; outside review of PR #1232)
      // (written OC, the same acyl: its bonds meet the C, never the O)
      g = !carbonyl ? atomLabelGraph(a, own - later, doc.degree(id)) : own ? labelGraph('CO', own - later) : CARBONYL_LIGAND;
      // (an N2 or O2 label given a charge, its own or an ate complex's, is the N–N or O–O chain the
      // charge goes on, as before: N≡N or O=O with a charged atom has a valence no atom has)
      const bonds = readingBonds(a.label, own - later, a.charge + (charged.get(id) ?? 0));
      if (g && !a.group && bonds !== own - later) g = labelGraph(a.label, bonds);
      // (a metal written last with only lone pairs drawn to it, a phosphine's to ClPd or an ether's to BrMg: they go to the metal, as an ordinary bond does)
      if (g && !a.group && own - later === 0 && isMetalAtom(a) && !isMetal(g.atoms[0].z) && (doc.adj.get(id) ?? []).some((bid) => { const b = doc.bonds.get(bid)!; return dative.has(bid) || (b.display === 'dative' && b.a2 === id); })) {
        const joined = atomLabelGraph(a, 1, doc.degree(id));
        if (joined && isMetal(joined.atoms[0].z) && joined.atoms.length === g.atoms.length) { g = joined; swapped = true; }
      }
      // (superoxide, peroxide and the like with their charges, unpaired electron and no hydrogens)
      const charged2 = !a.group && !charged.get(id) ? chargedDiatomic(a.label, own - later, a.charge) : undefined;
      if (charged2) { g = charged2; inGraph = true; }
      else if (!a.group && unreadIon(a.label, own - later, a.charge)) g = null;
      // (a neutral ligand written in it, PdCl2(dppe), PtCl2(en), Fe(CO)5, gives its metal a lone
      // pair: the bond is dative, left out for the engine and a coordination bond in a file, as a
      // drawn one is, and the giving atom keeps its own hydrogens)
      // (a bond at a later atom is that atom's, not the first's: the NH3 of H3NPtCl joined at its Pt gives
      // its pair, and the P of Ph3PPdCl joined at the P has none to give)
      // (and one inside a contracted label's group, the [NH3], [OH2] or [PH3] of [Pd](Cl)[NH3], which its
      // SMILES can only join by an ordinary bond: else it would lose a hydrogen. Written as a drawn line from such a
      // ligand is, a coordination bond, for the engine too; #1503)
      if (g && !carbonyl) g = (a.group ? givenPairs(g, '', { files: true, ext: own }) : givenPairs(g, a.label, { files: files || opts.coordination, ext: own - later, later: laterAt, charge: a.charge })) ?? g;
      // (a diazoalkane's lone pair given to aluminum, gallium or indium is an ate complex's bond: its +
      // charge, added below, goes on the end N, which has none left, C=N⁺=N–Al⁻)
      const between = labelBridge(doc, a), bridge = charged.has(id) && between?.gives === undefined ? null : between;
      if (bridge) { g = bridge.graph; bridgeEnd.set(id, bridge); }
      // (no more atoms than any drawing has: thousands of labels of thousands of atoms each, from a made-up file, would use up the memory)
      if (g && !fits(g)) { g = null; full = true; bridgeEnd.delete(id); }
      if (!g) unknown.push(a.label);
    }
    // (for a file, a label standing for an undefined group, R1, Ar, X, is written as that label)
    const dummyLabel = !!a.label && (!g || (files && g.atoms.length === 1 && g.atoms[0].dummy));
    if (!g || g.atoms.length === 0 || dummyLabel) {
      attach.set(id, atoms.length);
      const rad = a.radical === 'singlet' || carbene.has(id) ? 1 : a.radical === 'doublet' ? 2 : a.radical === 'triplet' ? 3 : 0;
      const sym = dummyLabel ? generic : SYMBOLS[a.z] || generic;
      if (sym === generic) genericAt.push([atoms.length, (a.label ?? '').trim()]);
      // (an unlabelled tin, typed Sn or from the periodic table, has the hydrogens the app's rule
      // gives it, CH3SnH3 and SnH4, which the engine would count otherwise (its first valence for Sn
      // is 2): its valence is written, as for a label that states them; coordinators #1173)
      const stated = !a.label && !hapticValence.has(id) ? unlabelledStatedValence(doc, id, a, dative, kekule, charged.get(id) ?? 0) : undefined;
      const iso = opts.attachKinds && a.attach ? attachCode(a.attach, a.attachNum) : a.isotope;
      // an R group numbered as drawn (R1) is an R# atom with its number (BIOVIA CTfile: M  RGP, RGROUPS=)
      const rg = files && dummyLabel ? numberedRGroup(a.label!) : null;
      // (an unlabelled lead, aluminum, magnesium, gallium or indium with bonds, typed, picked from the
      // periodic table or read from a file, shows no hydrogen: written with its bonds as its valence, as
      // a bare label is (shownValence), so a reader adds none, Me3Pb not Me3PbH; outside review of PR #1232)
      // (not one given the charge of an ate complex here, the Al⁻ of a chloride bridge, which is left as it was)
      // (the Al⁺ or Mg⁺ of a Cp's anion, whose bond to the ring is left out: its own bonds, and no hydrogens)
      const cation = !a.label ? cationBonds(id, a) : undefined;
      // (a halogen's cation alone, drawn Cl⁺: the hydrogens the drawing shows, none, where the engine gives it two)
      const bare = cation !== undefined ? cation : !a.label && a.charge > 0 && HALOGEN.has(a.z) && onItsOwn(id) ? ruleHydrogens(a.z, 0, a.charge, a.radical) : !a.label && !hapticValence.has(id) && !charged.has(id) && STATED_H(a.z) && !hasImplicitH(a.z)
        ? shownValence(doc, id, SYMBOLS[a.z], a.z, a.charge, dative, hapticKekule, kekule, oxides)
          // (one bonded only to a bridging SPh that gives it its pair: no bond of its own, and no hydrogens)
          ?? ((doc.adj.get(id) ?? []).every((b) => bridging.has(b)) && doc.degree(id) ? 0 : undefined)
        : undefined;
      atoms.push({
        sym: rg ? 'R#' : sym, x, y, charge: drawn.charge + (charged.get(id) ?? 0), iso, rad, ...(opts.maps && a.mapNo ? { map: a.mapNo } : {}), ...(hapticValence.has(id) ? { val: hapticValence.get(id)! } : stated !== undefined ? { val: stated } : bare !== undefined ? { val: bare } : {}),
        ...(rg ? { rg: +rg[1] } : aliases && dummyLabel ? { alias: a.label! } : {}), ...((files || opts.enhanced) && a.enhStereo ? { enh: a.enhStereo } : {}),
      });
      map.push(id);
      continue;
    }
    const base = atoms.length;
    attach.set(id, base);
    // (a label read from its text: a bond that meets another of its characters goes to that atom)
    // (also one with its group kept from the file, where that group is the label read as written,
    // atom for atom: then its atoms are the label's in the same order)
    const asWritten = (): boolean => readAsWritten(labelGraph(a.label!, own, doc.degree(id)), g!);
    if (a.label && (!a.group || asWritten()) && g.atoms.length > 1 && !(isCarbonylLabel(a.label) && toMetal(id))) labelAt.set(id, { base, label: a.label, ext: swapped ? own + 1 : own, read: swapped ? 1 : own - later, n: g.atoms.length, ...(a.group ? { kept: g } : {}), ...(g.atoms.filter((x) => isMetal(x.z)).length === 1 ? { metal: g.atoms.findIndex((x) => isMetal(x.z)) } : {}) });
    if (a.label && !a.group && !a.charge && doc.degree(id) > 1) g = wholeNitrate(g);
    const onO = a.label ? oxoanionOxygens(g) : [];
    if (onO.length) anionAt.set(id, onO);
    // For a file, the group's atoms laid out at bond length, away from the atoms it is bonded to, and
    // marked as a superatom S-group with the label, so other programs (and this one) show the label.
    // (laid out for the engine too where the group has stereo, which the places show)
    let laid: { x: number; y: number }[] | null = null;
    // (whether it is between two bonds at an angle, not in a line or among three: only then does the drawing say which side its group is on)
    let bent = false;
    // (nor with two groups of its own on that atom, CMe(OH) or CMe(OH)CH2: the text doesn't say which is on which side)
    const groups = g.bonds.filter((b) => (b.a === 0 || b.b === 0) && (g.atoms[b.a === 0 ? b.b : b.a].z !== 1 || !!g.atoms[b.a === 0 ? b.b : b.a].iso)).length;
    const twoSides = groups > (bridgeEnd.has(id) ? 2 : 1);
    let sidesUnsaid = false;
    for (const bid of unsaidWedges(doc, a, g)) {
      const far = endOf(id, doc.bonds.get(bid)!) !== base;
      if (far && !bridgeEnd.has(id)) continue;
      noSides.add(bid);
      sidesUnsaid = true;
    }
    // (a wedge that stays on its first atom, the CHMe of CHMeCMe(OH), keeps the and/or mark there)
    if (sidesUnsaid && (doc.adj.get(id) ?? []).some((bid) => { const b = doc.bonds.get(bid)!; return !noSides.has(bid) && wedgeEnd(doc, b)?.at === id && endOf(id, b) === base; })) sidesUnsaid = false;
    // (the label's other end, the CH(OH) of CH2CH(OH), where only that one can be a stereocentre: the R or S is the label's)
    const otherEnd = bridgeEnd.has(id) ? laterCentre(bridgeEnd.get(id)!) : undefined;
    const marked = !opts.stereo && hasStereoMarks(g);
    if (marked) stereoLabels.push({ base, g });
    // (and where it is between two atoms, so that a wedge from it says the same to the engine as in a file, however the drawing is turned)
    // (with a wedge from it too, CHMe in a chain: its group goes where the drawing leaves room for it, opposite its bonds, which the wedge is read by)
    // (and with a double bond from it, =CMe–, whose E or Z the group's place shows)
    // (the metal a phosphine's PMe or a sulfoxide's S(O) was on is one of its sides, where only the ligand is taken: marksWithoutAcceptor)
    const metal = stand?.moves.has(id) ? undefined : opts.held?.get(id);
    const shown = doc.degree(id) > 1 && (!!metal?.mark || (doc.adj.get(id) ?? []).some((bid) => { const b = doc.bonds.get(bid)!; return b.order === 2 || wedgeEnd(doc, b)?.at === id; }));
    if (files || marked || shown || bridgeEnd.has(id)) {
      // (not by a hydrogen or an ionic bond, which is no side of the label's own, but for the ionic one of a diazoalkane's N2 to its metal)
      // (nor, where a wedge or double bond is read by it, by a dative bond from its group: sideBonds)
      const sides = new Set(shown || bridgeEnd.has(id) ? sideBonds(doc, id) : []);
      // (nor, in a chain, the OCH(Me) of a diether, by one to a metal: its two ends are the bonds of the chain)
      const chain = bridgeEnd.get(id);
      const joins = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => ((sides.size ? sides.has(b.id) : b.display !== 'hydrogen' && b.display !== 'ionic') && !(chain && outsideValence(b))) || b.id === chain?.gives);
      const near: Vec[] = joins.map((b) => (b.a1 === id ? b.a2 : b.a1)).filter((n) => inSet.has(n)).map((n) => stand?.moves.get(n) ?? doc.atoms.get(n)!);
      if (shown && metal && !chain) near.push({ x: a.x + metal.x, y: a.y + metal.y });
      const mx = near.reduce((t, p) => t + (p.x - first.x) / L, 0) / (near.length || 1), my = near.reduce((t, p) => t - (p.y - first.y) / L, 0) / (near.length || 1);
      const len = Math.hypot(x - mx, y - my);
      if (near.length === 2) {
        const [p, q] = near.map((n) => { const u = (n.x - first.x) / L - x, v = -(n.y - first.y) / L - y, d = Math.hypot(u, v) || 1; return { x: u / d, y: v / d }; });
        bent = Math.hypot(p.x + q.x, p.y + q.y) > 0.1;
      }
      // (one between two atoms: its atoms along the line where the label is, each end towards its own neighbor)
      const link = bridgeEnd.get(id), far = link && doc.bonds.get(link.second);
      if (!link || !far) laid = layOutGroup(g, x, y, near.length && len > 1e-6 ? { x: (x - mx) / len, y: (y - my) / len } : { x: 1, y: 0 });
      const behind = laid && shown && near.length > 2 ? besideWedge(doc, id, stand?.moves, metal) : null;
      if (laid && behind) laid = turnedAway(g, laid, behind);
      else if (laid && shown && near.length > 1 && len > 1e-6) laid = turnedAway(g, laid, { x: x - mx, y: y - my });
      if (link && far) {
        const q = doc.atoms.get(far.a1 === id ? far.a2 : far.a1)!, to = stand?.moves.get(q.id) ?? q;
        const other = joins.find((b) => b !== far)!;
        const p = doc.atoms.get(other.a1 === id ? other.a2 : other.a1)!, from = stand?.moves.get(p.id) ?? p;
        const dx = to.x - from.x, dy = from.y - to.y, d = Math.hypot(dx, dy) || 1;
        laid = alongLink(g, link.at, bendSide(from, at, to)).map(([s, t]) => ({ x: x + (s * dx - t * dy) / d, y: y + (s * dy + t * dx) / d }));
      }
      if (files && asGroup(g, a.label!, labelZ(g, a.z), doc.degree(id) > 0)) sgroups.push({ atoms: g.atoms.map((_, k) => base + k), label: (ionOnMetal(doc, drawn) ?? oxyanionOnMetal(doc, drawn) ? drawn : a).label! });
    }
    // the label's own charge (the charge tool's, or one kept from a CDXML file: PPh3 +, CO2 −) goes on
    // its first atom, unless the charge is negative and that atom can't take it with its bonds:
    // then on the group's first O, S or N that would carry one (CO2 − is the carboxylate's O⁻, not C⁻;
    // SO3 − the sulfonate's; review F1d-R02)
    const q = inGraph ? 0 : a.charge + (charged.get(id) ?? 0);
    let qAt = 0;
    // (a ligand's charge of two or more, salen's 2−: one on each of its donors, negativeChargeSites)
    let shared: number[] | null = null;
    // (a label written ligand first and bonded by a later atom, ClPtCH2: the metal's charge, not the Cl's)
    const metalAt = q && labelAt.has(id) ? chargedMetal(a.label!, g, new Set((doc.adj.get(id) ?? []).map((bid) => endOf(id, doc.bonds.get(bid)!) - base))) : undefined;
    if (metalAt !== undefined) qAt = metalAt;
    else if (q > 0 && a.label && !(doc.adj.get(id) ?? []).length) {
      const used = g.atoms.map((_, k) => valenceOfBonds(g.bonds.filter((x) => x.a === k || x.b === k).map((x) => x.order)));
      // (a whole cation's, CH3NH3 or Ph2PCH2PPh3 with a +: its N's or P's)
      qAt = Math.max(0, metalAfterRing(a.label, g.atoms.map((ga) => ga.z), !!a.group)) || (q === 1 && !g.atoms.some((x) => isMetal(x.z)) ? oniumSite(g.atoms, used, 0) : 0);
    }
    else if ((q < 0 || q === 1) && g.atoms.length > 1) {
      const used = g.atoms.map(() => 0);
      for (const gb of g.bonds) { const o = gb.order === 1.5 ? 1.5 : gb.order; used[gb.a] += o; used[gb.b] += o; }
      // (a bond drawn to a later atom of the label, by its BeginAttach or EndAttach, is that atom's, not the first's)
      const met = new Map<number, number[]>();
      for (const bid of doc.adj.get(id) ?? []) {
        const xb = doc.bonds.get(bid)!;
        if (outside(xb) || (q > 0 && dative.has(bid))) continue;
        const k = endOf(id, xb) - base, to = k > 0 && k < g.atoms.length ? k : 0;
        met.set(to, [...(met.get(to) ?? []), xb.order]);
      }
      for (const [k, orders] of met) used[k] += valenceOfBonds(orders);
      // (B of B(OH)3 − takes it with its four bonds, as a borate is drawn; review F1e-R02)
      qAt = labelChargeOnRing(doc, a) ? 0 : negativeChargeSite(g.atoms, used, 0, q, undefined, g.bonds);
      if (q < -1 && qAt >= 0 && NICKNAMES[a.label!] && !g.atoms.some((x) => isMetal(x.z))) shared = negativeChargeSites(g.atoms, g.bonds, -q, (k) => !g.atoms[k].dummy);
    }
    const given = (k: number): number => (shared ? (shared.includes(k) ? -1 : 0) : k === qAt ? q : 0);
    // A bonded label that is its element with the hydrogens it shows (N, NH on a methyl) means that
    // atom with those hydrogens, whatever the valence rule gives (maintainer, 2026-11-23): its valence is
    // written (V2000 vvv, V3000 VAL=; BIOVIA CTfile Formats), so the engine and every reader take
    // the count as shown ([N] in SMILES). Check Structure warns when that valence is unusual.
    // (a charge typed in the label, N+ or NH+, is the atom's too: the label is its element and hydrogens
    // without the sign, as for the bare N)
    // (a ring carbon labelled CH or C that a file writes as an η-bonded ligand's anion: its 1½ bonds
    // give the label no valence of its own, so it is the bonds as written out plus the hydrogens the
    // label shows, CH on a Cp 3; the bare symbol C shows none of its own and takes the anion's)
    // (and one labelled with a group of its own, CMe or CPh on a Cp: the bonds as written out plus
    // its bonds and hydrogens inside the label)
    const hv = hapticValence.get(id);
    // (a group label that writes no hydrogens on its first atom, CMe at an allyl's end, takes the anion's valence)
    const typedH = hv === undefined ? null : g.atoms.length > 1
      ? (g.atoms[0].hCount === undefined ? null : g.bonds.reduce((t, b) => t + (b.a === 0 || b.b === 0 ? (b.order === 1.5 ? 1 : b.order) : 0), 0) + g.atoms[0].hCount)
      : a.label !== SYMBOLS[a.z] || bareEnds.has(id) ? labelHydrogens(unboxedHydride(labelWithoutCharge(a.label!, a.z)), a.z) : null;
    // (another atom of an η-bonded chain or ring written out above, labelled with its hydrogens, CH or
    // CH2: the bonds as written out plus those hydrogens, not its drawn bonds', which the written-out
    // double bond may have changed)
    // (and the N or P of a neutral ring bonded through its middle, a pyrrole's NH: with no valence given it reads as a
    // pyrrolyl's, which has none)
    const nOnMiddle = files && [7, 15, 33].includes(a.z) && !a.charge && !!doc.centresOf.get(id)?.length && (labelHydrogens(a.label!, a.z) ?? 0) > 0;
    const inHapto = hv === undefined && g.atoms.length === 1 && (a.label !== SYMBOLS[a.z] || bareEnds.has(id)) && ((doc.adj.get(id) ?? []).some((bid) => hapticWritten.has(bid)) || nOnMiddle);
    const haptoH = inHapto ? labelHydrogens(unboxedHydride(labelWithoutCharge(a.label!, a.z)), a.z) : null;
    const cation = !a.group && a.label === SYMBOLS[a.z] ? cationBonds(id, a) : undefined;
    const plainVal = cation !== undefined ? cation : hv !== undefined ? (typedH !== null ? Math.round(own) + typedH : hv) : haptoH !== null ? Math.round(own) + haptoH : g.atoms.length === 1 ? shownValence(doc, id, unboxedHydride(labelWithoutCharge(a.label!, labelZ(g, a.z)!)), labelZ(g, a.z)!, a.charge + (charged.get(id) ?? 0) + g.atoms[0].charge, dative, hapticKekule, kekule, oxides) : undefined;
    // (a charge beside the ligand's own, the C⁻ of a ferrocene that lost a proton: always with its valence, which with its label tells it from the ligand's)
    const ownH = files && plainVal === undefined && a.charge && g.atoms.length === 1 ? labelHydrogens(labelWithoutCharge(a.label!, a.z), a.z) : null;
    const val = ownH !== null && saysOwnCharge(doc, a, ownH, () => (ligandAtoms ??= metalLigandAtoms(doc))) ? Math.round(own) + ownH : plainVal;
    // the drawn atom's own isotope and radical (a ¹³C typed CH2, a CH radical) go on the label's
    // first atom when that is the atom's element: the label's text doesn't say them (M  ISO, M  RAD)
    // (not an H-first label's, HN on a hydrogen atom: the drawn hydrogen's mass isn't the N's)
    // (but a ¹³C or a radical typed HC is its carbon's: labelMarksGoTo; labelZ(g, a.z) differs from a.z only for a hydrogen atom)
    const isoAt = a.isotope ? (a.group ? (labelMarksGoTo(a.z, g.atoms[0]?.z) ? 0 : -1) : labelIsotopeAtom(a.label!, a.z, g.atoms.map((x) => x.z), a.isotope)) : -1;
    const ownIso = isoAt >= 0 && !g.atoms[isoAt].iso ? a.isotope : 0;
    // (an ion read whole has its unpaired electron already: superoxide, S2 with a −)
    const ownRad = !(inGraph && g.atoms.some((x) => x.rad)) && labelMarksGoTo(a.z, g.atoms[0]?.z, a.group ? null : a.label, 'radical') ? (a.radical === 'singlet' ? 1 : a.radical === 'doublet' ? 2 : a.radical === 'triplet' ? 3 : 0) : 0;
    // A group written as SMILES (a nickname, or a contracted label's own group) fixes the hydrogens
    // of its bracketed atoms ([C] of IMes's carbene carbon: none). Where the engine would add more,
    // the atom's valence is written (V2000 vvv, V3000 VAL=), and for the engine, as for a text box
    // read as chemistry, the hydrogens it lacks as a carbene (two) or radical (one).
    const fixed = new Map<number, { val: number; rad: number }>();
    const abbreviation = !!(a.group || NICKNAMES[a.label!]);
    // (one atom too, a CH2 radical contracted under a name of its own: [CH2] keeps its two hydrogens)
    if ((g.atoms.length > 1 || (abbreviation && val === undefined)) && (abbreviation || g.atoms.some((ga) => (ga.hCount !== undefined && !ga.dummy && (ga.hCount || isMetal(ga.z)) && (STATED_H(ga.z) || ga.z === 15 || ga.z === 33)) || (ga.hCount === 0 && DIVALENT.has(ga.z) && !ga.charge)))) {
      const used = g.atoms.map((_, k) => (k === 0 ? own : 0));
      // (a bond that meets another atom of the label, by its BeginAttach or EndAttach, counts on
      // that atom, not the first: F–CH2SiH2–Cl keeps both of the SiH2's hydrogens)
      for (const bid of doc.adj.get(id) ?? []) {
        const xb = doc.bonds.get(bid)!;
        if (outside(xb) || dative.has(xb.id) || ateLater.get(xb.id) === id) continue;
        const k = endOf(id, xb) - base;
        if (k > 0 && k < g.atoms.length) { const v = valenceOfBonds([kekule.get(xb.id) ?? xb.order]); used[0] -= v; used[k] += v; }
      }
      // (a coordination bond, order 9 in a saved file, takes none of either atom's valence)
      const coordAt = g.atoms.map(() => 0);
      const pairs = kekulize(g), isocyanides = isocyanidesOn(g);
      for (const kb of pairs) { used[kb.a] += kb.order; used[kb.b] += kb.order; if (kb.order === 9) { coordAt[kb.a] += 9; coordAt[kb.b] += 9; } }
      g.atoms.forEach((ga, k) => {
        if (ga.hCount === undefined || ga.dummy) return;
        if (!hasImplicitH(ga.z) || [15, 33, 50].includes(ga.z)) {
          // (hydrogens written on an element the engine counts otherwise, the SnH2 or PbH2 of a label: kept by its valence)
          // (a metal whose label says it has none, (PPh3)2SnCl2 or (THF)2Pb: its bonds only)
          const v = ga.hCount === 0 && isMetal(ga.z) ? Math.round(used[k] - coordAt[k]) : statedValence(ga, used[k] - coordAt[k], ga.charge + given(k), pairs.some((b) => b.order === 2 && (b.a === k || b.b === k)), isocyanides[k]);
          if (v !== undefined) { fixed.set(k, { val: v, rad: 0 }); return; }
          if (!hasImplicitH(ga.z)) return;
        }
        // (and the Ge of GeCl2, the C of a carbene written in a metal's label, Pd(IMes)Cl2, its pair given to the metal)
        if (!abbreviation && !(DIVALENT.has(ga.z) && ga.hCount === 0 && !ga.charge && used[k] - coordAt[k] === 2)) return;
        const v = used[k] - coordAt[k], missing = implicitHydrogens(ga.z, v, ga.charge + given(k)) - ga.hCount;
        if (missing > 0) fixed.set(k, { val: Math.round(v) + ga.hCount, rad: files ? 0 : missing === 1 ? 2 : missing === 2 ? 1 : 0 });
      });
    }
    // (H2Cl⁺ or Cl⁺ alone)
    const halonium = g.atoms.length === 1 && onItsOwn(id) ? haloniumValence(g.atoms[0], g.atoms[0].charge + given(0)) : undefined;
    if (halonium !== undefined && !fixed.has(0)) fixed.set(0, { val: halonium, rad: 0 });
    // (the + of an ate complex's donor on the later atom of this label that its bond meets, N⁺ of CH2NH2 on AlCl3)
    const laterPlus = new Map<number, number>();
    for (const bid of doc.adj.get(id) ?? []) {
      if (ateLater.get(bid) !== id) continue;
      const xb = doc.bonds.get(bid)!;
      const k = endOf(id, xb) - base;
      const at = k > 0 && k < g.atoms.length ? k : 0;
      laterPlus.set(at, (laterPlus.get(at) ?? 0) + 1);
    }
    // (a stereocenter with one more group in its label, CMe or CHOH between two bonds or more, is drawn as well as one whose groups all are)
    const drawnOn = sideBonds(doc, id).filter((bid) => endOf(id, doc.bonds.get(bid)!) === base);
    // (with two groups in it, CMe(OH), nothing drawn says which is where)
    const oneGroup = g.bonds.filter((b) => b.a === 0 || b.b === 0).length === 1;
    // (two in a straight line leave its group no side of the page: a wedge says nothing then)
    const straight = !metal && inLine(doc, id, drawnOn);
    const oneOn = drawnOn.length >= 2 && !straight && drawnOn.every((bid) => doc.bonds.get(bid)!.order === 1) && oneGroup;
    if (straight && oneGroup && !isMetal(g.atoms[0].z)) for (const bid of drawnOn) if (wedgeEnd(doc, doc.bonds.get(bid)!)?.at === id) unsaid.add(bid);
    const three = oneOn && drawnOn.length + (metal ? 1 : 0) === 3 && !isMetal(g.atoms[0].z) ? marksAround(doc, id, stand?.moves, metal) : null;
    const kept = three && keptMark(three);
    if (three) { for (const l of three) if (l.up && l.bid !== kept) { if (l.bid < 0) metalUnsaid.add(id); else unsaid.add(l.bid); } }
    // (one that says the other hand than the metal's, which goes before it: told as left out)
    const told = three?.find((l) => l.up && l.bid === kept);
    if (three && told) for (const l of three) if (l.up && l.bid >= 0 && turnOf(three, l) !== turnOf(three, told)) against.add(l.bid);
    // (an and/or mark goes with the last wedge it is about)
    const wedges = drawnOn.filter((bid) => wedgeEnd(doc, doc.bonds.get(bid)!)?.at === id);
    if ((straight || (three && kept === null)) && wedges.length && wedges.every((bid) => unsaid.has(bid))) { sidesUnsaid = true; for (const bid of wedges) lost.add(bid); }
    g.atoms.forEach((ga, k) => {
      // (for the engine, spread expanded atoms a little so no two share a position)
      const ang = (k * 2.4);
      const r = k === 0 ? 0 : 0.35 + 0.05 * k;
      const sym = ga.dummy ? generic : SYMBOLS[ga.z] || generic;
      // (named by the group it stands for, R1 of OR1 or R1, so the same group matches in any label)
      if (sym === generic) genericAt.push([atoms.length, ga.generic ?? (g.atoms.length === 1 ? a.label!.trim() : `${a.label}/${k}`)]);
      atoms.push({ sym, x: laid ? laid[k].x : x + r * Math.cos(ang), y: laid ? laid[k].y : y + r * Math.sin(ang), charge: ga.charge + given(k) + (laterPlus.get(k) ?? 0), iso: k === isoAt && ownIso ? ownIso : ga.iso ?? 0, ...(k === 0 && ownRad ? { rad: ownRad } : ga.rad ? { rad: ga.rad } : {}), ...(k === 0 && opts.maps && a.mapNo ? { map: a.mapNo } : {}), ...(k === 0 && val !== undefined ? { val } : {}), ...(k === (otherEnd ?? 0) && (files || opts.enhanced) && a.enhStereo && !sidesUnsaid ? { enh: a.enhStereo } : {}), ...(k > 0 ? { on: id, ...(marked || k === otherEnd ? { own: id } : {}) } : {}) });
      const fx = fixed.get(k);
      if (fx && atoms[atoms.length - 1].val === undefined) atoms[atoms.length - 1] = { ...atoms[atoms.length - 1], val: fx.val, ...(fx.rad && !atoms[atoms.length - 1].rad ? { rad: fx.rad } : {}) };
      map.push(k === 0 ? id : -1);
      // (the atom the label is on has its own place, opposite its bonds, where it is laid out for its wedge or double bond: CHMe shows its R or S, and CH2CH(OH) that of its other end)
      if (g!.atoms.length > 1 && !((k === 0 && oneOn) || (laid && shown && bent && (k === 0 ? !twoSides : k === otherEnd)))) inLabel.push(base + k);
    });
    // (a chain double bond inside the label, the CH=CH of CH=CHCH3, is "cis or trans", 3, as a
    // written group's is: its atoms are placed by the layout, not drawn, so their coordinates must
    // not give it an E or Z it hasn't got. Not a C=O or =CH2 end, nor a ring's, which have none.)
    // (heavy neighbours of each atom: each of the structure's bonds on the atom it meets, endOf)
    const deg = g.atoms.map(() => 0);
    for (const bid of doc.adj.get(id) ?? []) {
      const xb = doc.bonds.get(bid)!;
      if (!inSet.has(xb.a1 === id ? xb.a2 : xb.a1)) continue;
      const k = endOf(id, xb) - base;
      deg[k >= 0 && k < g.atoms.length ? k : 0]++;
    }
    const either = eitherDoubles(g, deg);
    // (nor has a carboxylate's C=O whose O is bonded to an aluminum as an ate complex's, C=O⁺–Al⁻, two sides)
    if (!files && (doc.adj.get(id) ?? []).some((bid) => between.includes(bid))) g.bonds.forEach((gb, i) => { if (gb.order === 2 && [[gb.a, gb.b], [gb.b, gb.a]].some(([o, c]) => g.atoms[o].z === 8 && deg[o] && g.atoms[c].z === 6)) either[i] = true; });
    g.bonds.forEach((gb, i) => bonds.push({ a: base + gb.a, b: base + gb.b, order: gb.order === 1.5 ? 4 : gb.order, stereo: either[i] ? 3 : 0 }));
  }
  // For a file, each multicentre point whose atoms are all written (a ring's middle for a hapto
  // bond, a variable attachment) is a "*" atom at its place, and its bonds multicentre bonds from it
  // (BIOVIA CTfile Formats, V3000 bond block: ENDPTS= with ATTACH=ALL or ANY), so ferrocene stays
  // one structure in the file. The chemistry engine leaves them out, as before.
  const star = new Map<number, number>();
  let multicentreLeft = 0, quadruple = 0, ionicLeft = 0, partialLeft = 0, partialAsHapto = 0;
  const partials: [number, number][] = [];
  if (files) for (const cid of [...centres].sort((p, r) => p - r)) {
    const c = doc.atoms.get(cid);
    if (!c?.multi || c.multi.length < 2 || !c.multi.every((m) => attach.has(m))) continue;
    if (!(doc.adj.get(cid) ?? []).some((bid) => { const b = doc.bonds.get(bid)!; return inSet.has(b.a1 === cid ? b.a2 : b.a1); })) continue;
    if (opts.multicentres === false) { multicentreLeft++; continue; }
    star.set(cid, atoms.length);
    atoms.push({ sym: '*', x: (c.x - first.x) / L, y: -(c.y - first.y) / L, charge: 0, iso: 0 });
    map.push(cid);
  }
  // A metal's partial bonds to both atoms of a bond (a dihydrogen, an agostic C–H or an alkene on a second metal,
  // split), which a molfile has no type for, are written as the hapto bond they say
  // (from the metal of a label that starts with its ligand, the Pd of ClPd, not from the label's first atom)
  const metalAt = (id: number): number => {
    const from = attach.get(id)!, n = labelAt.get(id)?.n ?? 1;
    for (let k = from; k < from + n; k++) if (isMetal(elementNumber(atoms[k].sym) ?? 0)) return k;
    return from;
  };
  const contacts: { metal: number; atoms: number[]; lines: number[]; star: number }[] = [], inContact = new Set<number>();
  if (files && opts.multicentres !== false) for (const id of ids) {
    if (!attach.has(id) || !takesContacts(doc.atoms.get(id))) continue;
    for (const { atoms: held, lines } of partialContacts(doc, id, attach, endOf)) {
      const at = held.map((m) => doc.atoms.get(m)!), mid = (k: 'x' | 'y') => at.reduce((t, a) => t + a[k], 0) / at.length;
      contacts.push({ metal: id, atoms: held, lines, star: atoms.length });
      for (const bid of lines) inContact.add(bid);
      partialAsHapto += lines.length;
      atoms.push({ sym: '*', x: (mid('x') - first.x) / L, y: -(mid('y') - first.y) / L, charge: 0, iso: 0 });
      map.push(-1);
    }
  }
  // (a text box naming a metal with neutral ligands, Fe(CO)5, keeps them joined in a file, as Expand
  // Label draws it (Species.drawn): a side-on ligand (cod, nbd), which it draws free, is free in
  // the file too, and dppf is bonded by both P. The engine gets them free, as it gets a drawn dative bond)
  // (species given with only their text read as a label's are)
  const typed: TypedAtoms[] = [];
  for (const sp of opts.species ?? []) {
    const base = atoms.length;
    // (no room for its atoms: named as not read, as a label is, and one atom of no element stands at its place)
    if (!fits(sp.graph)) {
      full = true;
      unknown.push(sp.text ?? '');
      genericAt.push([base, (sp.text ?? '').trim()]);
      atoms.push({ sym: generic, x: (sp.x - first.x) / L, y: -(sp.y - first.y) / L, charge: 0, iso: 0 });
      map.push(-1);
      typed.push({ x: (sp.from ?? sp).x, y: (sp.from ?? sp).y, atoms: [base], ...(sp.from ? { copy: true as const } : {}), ...(sp.made ? { made: sp.made } : {}) });
      continue;
    }
    pushWritten(((files || opts.coordination) && (sp.drawn ?? (sp.text && ligandsAsFiled(sp.text, sp.graph)))) || sp.graph, (sp.x - first.x) / L, -(sp.y - first.y) / L, -1);
    const at = sp.from ?? sp, own = atoms.slice(base).map((_, k) => base + k);
    typed.push({ x: at.x, y: at.y, atoms: own, ...(sp.from ? { copy: true as const } : {}), ...(sp.made ? { made: sp.made } : {}) });
    // (one of several atoms, BF4−, inside a repeat group's brackets is a group with its text for its label: read back
    // as that label at its place inside them, where its atoms laid out would lie across a bracket and be left out of the unit)
    if (files && own.length > 1 && sp.text && opts.repeats?.some((r) => r.holds?.(at))) sgroups.push({ atoms: own, label: sp.text });
  }
  const bondAt = new Map<number, [number, number]>();
  const seen = new Set<number>(inContact);
  // (from the atom of a label that its partial bond meets, the Si of CH2SiMe2, not always the first)
  for (const c of contacts) bonds.push({ a: c.star, b: metalAt(c.metal), order: 9, stereo: 0, endpts: c.atoms.map((m, k) => endOf(m, doc.bonds.get(c.lines[k])!)), attach: 'ALL' });
  for (const id of ids) {
    for (const bid of doc.adj.get(id) ?? []) {
      if (seen.has(bid)) continue;
      seen.add(bid);
      const b = doc.bonds.get(bid)!;
      const c = star.has(b.a1) ? b.a1 : star.has(b.a2) ? b.a2 : null;
      if (c !== null) {
        const other = c === b.a1 ? b.a2 : b.a1;
        if (!inSet.has(other)) continue;
        const ca = doc.atoms.get(c)!;
        // (a hapto bond is the ring giving the metal its electrons: a coordination bond, type 9, from
        // the "*" atom, as RDKit and Marvin write ferrocene; a variable attachment's bond is as drawn)
        bonds.push({ a: star.get(c)!, b: attach.get(other)!, order: ca.variable ? (b.order === 2 ? 2 : b.order === 3 ? 3 : 1) : 9, stereo: 0,
          endpts: ca.multi!.map((m) => attach.get(m)!), attach: ca.variable ? 'ANY' : 'ALL' });
        continue;
      }
      if (!inSet.has(b.a1) || !inSet.has(b.a2)) continue;
      // A dative bond joins two molecules that are each whole (the formula is the same), so the
      // engine gets none; a file keeps it as a coordination bond from the donor (a1), and a
      // hydrogen bond (a1 the H) as one, both V3000 types (BIOVIA CTfile: bond types 9 and 10).
      // (a line to an atom of an η-bonded ligand: a coordination bond from that atom in a file or for a 3-D model,
      // whichever way an arrow was drawn, and left out for the engine otherwise, as a hapto bond is, so ferrocene
      // is the same molecule drawn either way)
      const spoke = spokes.has(b.id), spokeLeft = spoke && !files && !opts.coordination;
      if (spokeLeft && !outsideValence(b)) continue;
      if (outside(b) && !(spoke && b.display === 'dative') && (files || !bridging.has(b.id))) {
        if ((files && b.display === 'hydrogen') || ((files || opts.coordination) && b.display === 'dative')) { bondAt.set(b.id, [endOf(b.a1, b), endOf(b.a2, b)]); bonds.push({ a: endOf(b.a1, b), b: endOf(b.a2, b), order: b.display === 'dative' ? 9 : 10, stereo: 0 }); }
        // (an ionic or partial bond has no molfile bond type: left out, and counted so a save can say
        // so, the engine's molfile too, which NMR ▸ Save to Library keeps)
        else if (b.display === 'ionic') ionicLeft++;
        else if (b.display !== 'dative' && b.display !== 'hydrogen') { partialLeft++; partials.push([endOf(b.a1, b), endOf(b.a2, b)]); }
        continue;
      }
      if (spokeLeft) continue;
      bondAt.set(b.id, [endOf(b.a1, b), endOf(b.a2, b)]);
      if (dative.has(b.id)) {
        // from the atom giving the bond to the metal (V2000 bond type 9, a coordination bond)
        const donor = isMetalAtom(doc.atoms.get(b.a1)) ? b.a2 : b.a1;
        // (a wedge on it, from a phosphorus: the engine reads the phosphorus by it; a file has none on such a bond)
        const mark = !files && stereoAnchor(doc, b) === donor ? stereoSense(b) : null;
        bonds.push({ a: endOf(donor, b), b: endOf(donor === b.a1 ? b.a2 : b.a1, b), order: 9, stereo: mark === 'up' ? 1 : mark === 'down' ? 6 : 0 });
        continue;
      }
      const order = kekule.get(b.id) ?? (b.order === 1.5 ? 4 : b.order === 2 ? 2 : b.order === 3 ? 3 : 1);
      // (no molfile has a quadruple bond: written single, and counted so a save can say so)
      if (b.order === 4) quadruple++;
      // a stereo bond is written from the atom it describes
      const flat = stand?.bonds.get(b.id);
      const drawn = flat ? { ...b, ...flat } : b;
      // (a wedge on a 1½ bond read as single describes its atom as on any single bond; one written
      // double or aromatic says nothing)
      const sense = order === 1 ? stereoSense(drawn) : null;
      const from = sense ? stereoAnchor(doc, drawn)! : drawn.a1;
      // (a crossed double bond, E or Z not known, is "cis or trans", 3: BIOVIA CTfile Formats, V2000
      // bond block; V3000 CFG=2. With 0 the coordinates would give it a geometry it hasn't got. One in
      // a ring of up to seven atoms is cis, with no E or Z to leave open (from eight, (E)-cyclooctene):
      // written plain. Only a ring of atoms the file holds, joined by bonds that count: not one closed
      // by a dative, hydrogen, ionic or partial bond, nor through a metal (an η² alkene drawn with a
      // bond from each carbon), nor through a label that stands for more than one atom.)
      if (sense && (noSides.has(b.id) || lost.has(b.id) || against.has(b.id))) wedgesUnsaid++;
      const stereo = unsaid.has(b.id) || noSides.has(b.id) ? 0 : sense === 'up' ? 1 : sense === 'down' ? 6 : sense === 'either' ? 4
        : order === 2 && b.order === 2 && drawn.display === 'wavy'
          && !drawnCisRing(doc, b, inSet) ? 3 : 0;
      const to = from === drawn.a1 ? drawn.a2 : drawn.a1;
      // (each end on the label atom it meets: b's own ends, BeginAttach on its a1)
      // (one to a label with nothing drawn on its other side, C=CHMe or C=NOH: where the label's group is was not drawn, so its E or Z is not known either)
      if (order === 2 && !stereo && [b.a1, b.a2].some((id) => { const k = attach.get(id); return !!doc.atoms.get(id)?.label && (doc.adj.get(id) ?? []).filter((x) => !outside(doc.bonds.get(x)!)).length === 1 && k !== undefined && map[k + 1] === -1; })) sideless.push(bonds.length);
      bonds.push({ a: endOf(from, b), b: endOf(to, b), order, stereo });
    }
  }
  /** Writes those of these double bonds that could be E or Z as either one. */
  const leaveOpen = (which: readonly number[]): void => {
    // (R groups by their names, and atoms by their isotopes: R1 is not R2, nor CH3 CD3)
    const named = new Map(genericAt), kind = (x: MAtom, k: number) => ({ z: elementNumber(x.sym) ?? 0, charge: x.charge, aromatic: false, ...(x.iso ? { iso: x.iso } : {}), ...(named.has(k) ? { dummy: true, generic: named.get(k) } : { dummy: false }) });
    const whole: MiniGraph = { atoms: atoms.map(kind), bonds: bonds.map((x) => ({ a: x.a, b: x.b, order: x.order })) };
    // (a typed Ph's ring and a drawn one's alike, and an atom with its hydrogens fixed or an unpaired electron as it is: C(Me)(•CH2) is no CMe2)
    if (bonds.some((x) => x.order === 4)) whole.bonds = kekulize(whole);
    const sums = atoms.map(() => 0);
    for (const x of whole.bonds) if (x.order < 4) { sums[x.a] += x.order; sums[x.b] += x.order; }
    atoms.forEach((x, k) => {
      const at = whole.atoms[k];
      if (x.val !== undefined) at.hCount = Math.max(0, x.val - sums[k]);
      else if (x.rad && hasImplicitH(at.z)) at.hCount = Math.max(0, implicitHydrogens(at.z, sums[k], at.charge) - (x.rad === 2 ? 1 : 2));
    });
    const either = eitherDoubles(whole, atoms.map(() => 0), Infinity, new Set(which));
    for (const k of which) if (either[k]) bonds[k] = { ...bonds[k], stereo: 3 };
  };
  if (sideless.length) leaveOpen(sideless);

  // An H-Dot or H-Dash (a ring-fusion carbon's hydrogen toward or away from the reader, as the
  // Ring-fusion H setting says) is written as the hydrogen it stands for implies: the carbon's
  // three bonds drawn, one of them a hash for a dot (the hydrogen up) or a wedge for a dash, so
  // cis- and trans-decalin drawn with them are two molecules (IUPAC 2006 recommendations,
  // Graphical representation of stereochemical configuration, Pure Appl. Chem. 78, 1897–1970: with
  // three bonds drawn and one hashed, the hydrogen not drawn is toward the reader). The bond is
  // written from this carbon, so it describes this carbon only. A carbon whose stereo a wedge
  // already gives keeps that wedge only.
  for (const id of ids) {
    const a = doc.atoms.get(id)!;
    const k = attach.get(id);
    // (or one its flat stand-in has)
    const hDot = stand?.dots?.get(id) ?? a.hDot;
    if (!hDot || stand?.unread?.has(id) || k === undefined || map[k] !== id || atoms[k].sym !== 'C' || atoms[k].charge || atoms[k].rad) continue;
    // (a carbon with an H: no label, or CH; and all its bonds written, none to an atom left out)
    if ((a.label && !/^(CH|HC)$/.test(a.label)) || doc.neighbors(id).length !== 3) continue;
    const mine = bonds.filter((b) => b.a === k || b.b === k);
    if (mine.length !== 3 || mine.some((b) => b.order !== 1 || b.endpts) || mine.some((b) => b.a === k && b.stereo)) continue;
    // With the three bonds within half a turn (a bridgehead drawn in perspective, a T), a hash on
    // the middle one reads the other way round: one of the two beside the widest gap is used.
    const may = besideGap(atoms, k, mine);
    // (a bond to an atom that is itself marked is left to that atom's mark, when there's another)
    const marked = (i: number) => map[i] >= 0 && !!doc.atoms.get(map[i])?.hDot;
    const free = may.filter((b) => !b.stereo);
    const pick = free.find((b) => !marked(b.a === k ? b.b : b.a)) ?? free[0];
    // (every bond it may use already a neighbor's wedge: a bond holds one wedge, so the mark is
    // left unwritten rather than put on the middle bond of a fan, where it would read the other way)
    if (!pick) continue;
    if (pick.b === k) [pick.a, pick.b] = [k, pick.a];
    pick.stereo = hDot === 'dot' ? 6 : 1;
  }
  const donors: Donors = new Map();
  marksWithoutAcceptor(doc, ids, inSet, atoms, bonds, attach, bondAt,
    (id) => !!stand && [id, ...doc.neighbors(id).map((n) => n.id)].some((n) => stand.moves.has(n)), (id, b) => endOf(id, b) === attach.get(id), opts.held, files || !!opts.coordination, (id, bid) => (bid === undefined ? metalUnsaid.has(id) : unsaid.has(bid)), opts.stereo ? { free: opts.freeDonors ?? donorStereo.free, donors, generic: genericAt } : undefined);
  // a double bond drawn in perspective (turned in 3-D, or beside a chair or boat) has its E or Z
  // read from its atoms' depths, where the picture seen edge-on can't tell it (coordinators #795);
  // a saved or copied molfile too (MOL, SDF, RXN, CML), which another program reads E or Z from
  // the same way (review of #795)
  keepDepthDoubles(doc, inSet, atoms, bonds, attach);
  // (an end with both its groups on one side of the double bond's line has no sides to read: the engine would take whichever was drawn first)
  const beside = new Map<number, number[]>();
  for (const w of bonds) if (w.order === 2 && !w.stereo) { beside.set(w.a, []); beside.set(w.b, []); }
  if (beside.size) for (const w of bonds) if (w.order < 9) { beside.get(w.a)?.push(w.b); beside.get(w.b)?.push(w.a); }
  const oneSided = bonds.flatMap((w, k) => (w.order === 2 && !w.stereo && (bothOneSide(atoms, beside, w.a, w.b) || bothOneSide(atoms, beside, w.b, w.a)) ? [k] : [])).filter((k) => {
    const [x, y] = [map[bonds[k].a], map[bonds[k].b]], b = x >= 0 && y >= 0 ? doc.bondBetween(x, y) : undefined;
    return !!b && !drawnCisRing(doc, b, inSet);
  });
  if (oneSided.length) leaveOpen(oneSided);
  writeLabelStereo(stereoLabels, atoms, bonds);
  labelAdductsAsAte(atoms, bonds, bondAt.values(), files);
  if (files) hydridesAsAtoms(atoms, bonds, map, inLabel, sgroups, (id) => doc.atoms.get(id)?.label ?? undefined);
  else hydridesPastDonors(atoms, bonds);
  if (!opts.keepOrder) hydrogensLast(atoms, bonds, map, inLabel, genericAt, sgroups, bondAt, typed, contacts, partials);
  if (opts.genericKeys) {
    const keys = opts.genericKeys;
    for (const [i, label] of genericAt) {
      const k = `${label}\u0000${atoms[i].iso}`;
      if (!keys.has(k)) keys.set(k, keys.size + 1);
      atoms[i] = { ...atoms[i], iso: keys.get(k)! };
    }
  }
  const head = [name.slice(0, 80), molProgramLine(), ''];
  // The chiral flag (BIOVIA CTfile: 1 = the wedges show the absolute configuration, 0 = only the
  // relative one; review F1-R02): 1 only where the drawing says so, by an Abs chiral flag beside the
  // structure (Chemistry > Chiral Flag; one read from a file comes back as that flag) or a centre
  // marked abs. Wedges alone, a Rac flag or a Rel flag give 0. In V3000 a Rac or Rel structure's
  // wedged centres also go in an and (Rac) or or (Rel) group of their own, which says which it is.
  // Wedges alone give 1 instead when Settings ▸ Preferences says they mean one enantiomer
  // (chiralPrefs): such a structure is written as if it had an Abs flag.
  // (the engine's molfile reads the flags too: a Rac or Rel structure's wedged centres go in its
  // and/or group, so its SMILES says racemic or relative rather than one enantiomer)
  // (the drawn atom a written one belongs to: a label's, for a centre inside its group)
  const from = (k: number) => (map[k] >= 0 ? map[k] : atoms[k].own ?? -1);
  const flagOf = files || opts.enhanced ? flagsByAtom(doc, ids, opts.flagOwners) : new Map<number, { flag: ChiralFlag; frag: number }>();
  if (files && chiralPrefs.unflagged === 'absolute') {
    for (const b of bonds) {
      if ((b.stereo !== 1 && b.stereo !== 6) || from(b.a) < 0 || atoms[b.a].enh || flagOf.has(from(b.a))) continue;
      const frag = doc.fragmentOf(from(b.a));
      // (no spread into Math.min: a structure of a few hundred thousand atoms would overflow the stack)
      let first = Infinity;
      for (const k of frag) if (k < first) first = k;
      for (const k of frag) flagOf.set(k, { flag: 'Absolute', frag: first });
    }
  }
  const flags = new Set([...flagOf.values()].map((f) => f.flag));
  const hasAbs = files && (flags.has('Absolute') || atoms.some((t) => t.enh?.type === 'abs'));
  const racRel = flags.has('Racemic') || flags.has('Relative');
  // (V2000's counts line has three columns for each count: more than 999 atoms or bonds, the
  // engine's molfile included, go as V3000)
  const big = atoms.length > 999 || bonds.length > 999 ? 'more than 999 atoms or bonds' : atomFieldsV3000(atoms);
  // (a Rac or Rel flag on wedged centres: V2000 can say only 0, the same as no flag; V3000's
  // and/or groups say which, review F1b-R13)
  const relWedges = racRel && bonds.some((b) => (b.stereo === 1 || b.stereo === 6) && from(b.a) >= 0 && flagOf.get(from(b.a))?.flag !== 'Absolute' && !!flagOf.get(from(b.a)));
  const flagGroups = files && relWedges ? 'a Rac or Rel chiral flag' : null;
  // (Abs structures beside wedged ones with no flag in one file: V2000's one flag would make them
  // all absolute. V3000 says it without touching the others: the file's flag 0, and the Abs
  // structures' wedged centres in the absolute collection (STEABS), which the reader turns back
  // into their Abs flags; review F1c-R03, F1d-R04. Each unflagged structure's wedged centres go in
  // an and group of their own (STERACn), so every reader agrees they are racemic rather than
  // reading the file's flag 0 its own way: BIOVIA CTfile Formats 2026, Stereochemistry, gives
  // wedges without the chiral flag as "a mixture of the stereoisomer as drawn and its enantiomer",
  // which is what an and group says, and Ketcher, for one, reads such centres otherwise (Ketcher
  // issue #56). The maintainer's decision, 2026-11-23. This program's reader turns the group back into an
  // unflagged structure.)
  // (for the engine, and for an RXN file's species (groupsAcross), a Rac or Rel structure's group is
  // numbered across the whole drawing: after every group drawn anywhere in it, then by the flagged
  // structures' order in it, each its own number whatever else this molfile holds. A reaction's
  // species are written one at a time and their groups kept as named here (groupsAsInMolblock, an
  // RXN file written here read back numbered across the reaction), so two species with a Rac flag
  // each must not both be &1, nor one's flag group take the number another structure's flag or
  // drawn group has. A file of its own keeps its numbering from 1.)
  // (the owners worked out again only for a Rac or Rel structure, which needs every flagged structure's order)
  // (worked out once, and only when a group is written: a Rac or Rel flag's, or an unflagged
  // structure's beside an Abs one. `drawing`: the whole drawing when `doc` is a copy of one
  // structure, so the groups drawn on other structures are counted; review of #1285)
  const drawing = opts.drawing ?? doc;
  let acrossMemo: AcrossRanks | undefined;
  // (kept for the drawing as it stands and the flag owners given, so a file of many species written
  // one at a time, an SD or RXN file's, works them out once, not again for each species)
  const across = (!files || opts.groupsAcross) && (files || opts.enhanced) ? () => (acrossMemo ??= acrossOf(drawing, opts.flagOwners) ?? keepAcross(drawing, opts.flagOwners, (() => {
    const owners = opts.flagOwners ?? flagOwners(drawing);
    const used = usedStereoGroups(drawing);
    // (no spread into Math.max: a drawing of very many groups would overflow the stack)
    const base = { and: 0, or: 0 };
    for (const g of used.and) if (g > base.and) base.and = g;
    for (const g of used.or) if (g > base.or) base.or = g;
    const rank = { and: new Map<number, number>(), or: new Map<number, number>() };
    // (the pieces a structure was cut into share its flag, and so its number: polymer-smiles.ts)
    const numbers = { and: new Map<number, number>(), or: new Map<number, number>() };
    for (const k of [...owners.keys()].sort((a, b) => a - b)) {
      const flag = owners.get(k)!;
      const type = flag.symbol === 'Racemic' ? 'and' : flag.symbol === 'Relative' ? 'or' : null;
      if (!type) continue;
      const n = numbers[type].get(flag.id) ?? base[type] + numbers[type].size + 1;
      numbers[type].set(flag.id, n);
      rank[type].set(k, n);
    }
    return { rank, top: { and: base.and + numbers.and.size, or: base.or + numbers.or.size } };
  })())) : null;
  const unflagged = (k: number) => from(k) >= 0 && !flagOf.has(from(k)) && !atoms[k].enh;
  const mixedAbs = files && hasAbs && bonds.some((b) => (b.stereo === 1 || b.stereo === 6) && unflagged(b.a)) ? 'structures with and without an Abs chiral flag' : null;
  // (and/or groups asked for the engine, for a SMILES that keeps them: V3000 collections)
  const groups = opts.enhanced && (relWedges || atoms.some((t) => t.enh && t.enh.type !== 'abs')) ? 'and/or stereo groups' : null;
  const because = opts.v3000 ? null : (files ? needsV3000(atoms, bonds) ?? flagGroups ?? mixedAbs : groups) ?? big;
  const v3 = !!(opts.v3000 || because);
  // (keys in a V3000 molfile, for any reason: a key over 999, which doesn't fit V2000's three-column
  // M  ISO field, many atoms, or V3000 asked for. The chemistry engine reads a V3000 "*" as an
  // any-atom query and drops its MASS, but keeps the MASS of an "R" atom, a dummy atom to it too:
  // checked with RDKit 2026.09.1. So every keyed generic atom goes as R, or two keys would merge.)
  if (opts.genericKeys && v3) for (const [i] of genericAt) if (atoms[i].sym === '*') atoms[i] = { ...atoms[i], sym: 'R' };
  // (an attachment point's kind is its MASS too, so in V3000 it goes as R the same way: a HAMMETT
  // cell with a Rac flag beside its wavy bond)
  if (opts.attachKinds && v3) for (let i = 0; i < atoms.length; i++) if (atoms[i].sym === '*' && atoms[i].iso) atoms[i] = { ...atoms[i], sym: 'R' };
  if (files && v3 && mixedAbs) {
    // (after every flag's group numbered across the drawing, so an unflagged structure's group is never one of those)
    // (with groupsAcross, each unflagged wedged structure of the drawing has its own number above
    // those, by its order in the drawing, so two species of one RXN file, each with Abs and
    // unflagged structures, never both write STERAC of the same number; review of #1285)
    const acr = across?.();
    const ranks = acr ? unflaggedRanks(drawing, opts.flagOwners ?? flagOwners(drawing), acr.top.and) : null;
    let nextAnd = acr ? acr.top.and + (ranks?.size ?? 0) : 0;
    for (const t of atoms) if (t.enh?.type === 'and') nextAnd = Math.max(nextAnd, t.enh.group ?? 1);
    const andOf = new Map<number, EnhancedStereo>();
    // (each structure's first atom, worked out once for all its atoms: not again for each wedge in it)
    const firstOf = new Map<number, number>();
    const fragOf = (id: number) => {
      let first = firstOf.get(id);
      if (first === undefined) {
        const frag = doc.fragmentOf(id);
        first = Infinity;
        for (const k of frag) if (k < first) first = k;
        for (const k of frag) firstOf.set(k, first);
      }
      return first;
    };
    for (const b of bonds) {
      if ((b.stereo !== 1 && b.stereo !== 6) || from(b.a) < 0 || atoms[b.a].enh) continue;
      const f = flagOf.get(from(b.a));
      if (f?.flag === 'Absolute') atoms[b.a] = { ...atoms[b.a], enh: { type: 'abs' } };
      else if (!f) {
        const frag = fragOf(from(b.a));
        if (!andOf.has(frag)) andOf.set(frag, { type: 'and', group: ranks?.get(frag) ?? ++nextAnd });
        atoms[b.a] = { ...atoms[b.a], enh: andOf.get(frag)! };
      }
    }
  }
  if ((files || opts.enhanced) && v3 && racRel) {
    const next = { and: 0, or: 0 };
    for (const t of atoms) if (t.enh && t.enh.type !== 'abs') next[t.enh.type] = Math.max(next[t.enh.type], t.enh.group ?? 1);
    const groupOf = new Map<number, EnhancedStereo>();
    for (const b of bonds) {
      if (b.stereo !== 1 && b.stereo !== 6) continue;
      const f = from(b.a) >= 0 ? flagOf.get(from(b.a)) : undefined;
      if (!f || f.flag === 'Absolute' || atoms[b.a].enh) continue;
      const type = f.flag === 'Racemic' ? 'and' : 'or';
      // (the ligands of one complex, taken without its metal, share its flag: one group, or a racemic pair would be a mixture with the meso form)
      const shared = opts.flagOwners?.get(f.frag)?.id ?? -1 - f.frag;
      if (!groupOf.has(shared)) {
        // (the rank is above every group drawn in the drawing, so it is used as it is: never
        // dropped for the next free number here, which could be another structure's rank)
        const acr = across?.();
        const at = acr?.rank[type].get(f.frag);
        const group = at ?? Math.max(next[type], acr?.top[type] ?? 0) + 1;
        next[type] = Math.max(next[type], group);
        groupOf.set(shared, { type, group });
      }
      atoms[b.a] = { ...atoms[b.a], enh: groupOf.get(shared)! };
    }
  }
  const chiral = hasAbs && (v3 || !racRel) && !(v3 && mixedAbs);
  const repeats = files && opts.repeats?.length ? multipleGroups(opts.repeats, map, sgroups, atoms.length, L, first, typed, contacts) : [];
  const extra = files ? { sgroups, chiral, ...(repeats.length ? { repeats } : {}) } : {};
  // (every bond the file writes as MDL's bond type 9, which some programs stop at: a coordination
  // bond, and a hapto or variable attachment bond, which has its end atoms with it (ENDPTS))
  const typeNine = files ? bonds.filter((b) => b.order === 9) : [], dativeKept = typeNine.filter((b) => !b.endpts).length;
  const out = { map, ...(donors.size ? { donors } : {}), owners: map.map((id, k) => (id >= 0 ? id : atoms[k].on ?? -1)), bondAt, ...(typed.length ? { typed } : {}), unknownLabels: unknown, inLabel, generic: genericAt, sgroups, ...(because ? { v3000Because: because } : {}), ...(multicentreLeft ? { multicentreLeft } : {}), ...(quadruple ? { quadrupleAsSingle: quadruple } : {}), ...(ionicLeft ? { ionicLeft } : {}), ...(partialLeft ? { partialLeft, partials } : {}), ...(wedgesUnsaid ? { wedgesUnsaid } : {}), ...(partialAsHapto ? { partialAsHapto } : {}), ...(dativeKept ? { dativeKept } : {}), ...(typeNine.length - dativeKept ? { haptoKept: typeNine.length - dativeKept } : {}) };
  if (opts.v3000 || because) return { molblock: v3000Molfile(head, atoms, bonds, extra), ...out };
  return { molblock: v2000Molfile(head, atoms, bonds, extra), ...out };
}

/**
 * The and group number of each structure of the drawing with wedged bonds and no chiral flag, by
 * its first atom, numbered after `above` in the drawing's order: an unflagged structure written
 * beside an Abs-flagged one goes in an and group of its own (toMolfile, mixedAbs), and in an RXN
 * file's species that number must be the drawing's, never one another species also writes.
 */
function unflaggedRanks(drawing: Doc, owners: Map<number, Shape>, above: number): Map<number, number> {
  const keys = new Set<number>();
  const keyOf = new Map<number, number>();
  for (const b of drawing.bonds.values()) {
    if (!isWedge(b.display) && b.display !== 'hash' && b.display !== 'bold') continue;
    let k = keyOf.get(b.a1);
    if (k === undefined) {
      const frag = drawing.fragmentOf(b.a1);
      k = Infinity;
      for (const id of frag) if (id < k) k = id;
      for (const id of frag) keyOf.set(id, k);
    }
    if (!owners.has(k)) keys.add(k);
  }
  for (const a of drawing.atoms.values()) {
    if (!a.hDot) continue;
    let k = keyOf.get(a.id);
    if (k === undefined) {
      const frag = drawing.fragmentOf(a.id);
      k = Infinity;
      for (const id of frag) if (id < k) k = id;
      for (const id of frag) keyOf.set(id, k);
    }
    if (!owners.has(k)) keys.add(k);
  }
  const out = new Map<number, number>();
  for (const k of [...keys].sort((p, q) => p - q)) out.set(k, above + out.size + 1);
  return out;
}

/**
 * The repeat groups given (MolfileOptions.repeats) by the file's atoms: each drawn atom with the
 * atoms its label is written as (its superatom group's), unit by unit in the same order, so the
 * reader can match each copied atom to the one shown. A group whose units don't come out alike (an
 * atom left out, a label written differently) is not written.
 */
function multipleGroups(groups: RepeatToWrite[], map: number[], sgroups: MSgroup[], n: number, L: number, first: { x: number; y: number }, typed: readonly TypedAtoms[] = [], contacts: readonly { metal: number; atoms: number[]; star: number }[] = []): MRepeat[] {
  const at = new Map<number, number>();
  map.forEach((id, i) => { if (id >= 0 && !at.has(id)) at.set(id, i); });
  const own = new Map<number, number[]>();
  for (const g of sgroups) { const h = g.atoms.find((k) => map[k] >= 0); if (h !== undefined) own.set(h, g.atoms.filter((k) => k !== h)); }
  const atomsOf = (id: number): number[] | null => { const i = at.get(id); return i === undefined ? null : [i, ...(own.get(i) ?? [])]; };
  const out: MRepeat[] = [];
  for (const g of groups) {
    // (a contact's "*" atom with the unit that has its metal and all of its atoms, as a hapto bond's middle is)
    const units = g.units.map((u) => {
      const inUnit = new Set(u);
      return [...u.map(atomsOf), ...contacts.filter((c) => inUnit.has(c.metal) && c.atoms.every((m) => inUnit.has(m))).map((c) => [c.star])];
    });
    if (units.some((u) => u.some((x) => !x))) continue;
    const sizes = units[0].map((x) => x!.length);
    if (units.some((u) => u.length !== sizes.length || u.some((x, k) => x!.length !== sizes[k]))) continue;
    const flat = units.map((u) => u.flatMap((x) => x!));
    // (a counterion typed as text inside the brackets, once for each unit: with its unit, as a drawn one is)
    const boxes: number[][][] = [];
    for (const t of typed) {
      if (!g.holds?.(t)) continue;
      if (t.copy) boxes.at(-1)!.push(t.atoms); else boxes.push([t.atoms]);
    }
    if (g.kind === 'SRU') for (const b of boxes) for (const a of b) flat[0] = [...flat[0], ...a];
    else if (boxes.every((b) => b.length === flat.length)) for (const b of boxes) b.forEach((a, k) => { flat[k] = [...flat[k], ...a]; });
    const all = flat.flat();
    if (new Set(all).size !== all.length || all.some((k) => k < 0 || k >= n)) continue;
    out.push({ kind: g.kind, atoms: all, parents: flat[0], mult: g.mult, label: g.label, brackets: g.brackets.map(([p, q]) => [(p.x - first.x) / L, -(p.y - first.y) / L, (q.x - first.x) / L, -(q.y - first.y) / L]), ...(g.round ? { round: true } : {}) });
  }
  return out;
}

/**
 * Where the atoms of a group with a bond at each end (labelBridge) go, along the line from one neighbor to the other and
 * across it, in bond lengths: the chain from its first atom to atom `end` within the label's half bond, its other atoms beside it,
 * the first of them on `side` (bendSide), where the drawing has room for it.
 */
export function alongLink(g: MiniGraph, end: number, side = 1): [number, number][] {
  const from = new Map<number, number>([[0, -1]]), queue = [0];
  for (const k of queue) for (const b of g.bonds) if (b.a === k || b.b === k) { const o = b.a === k ? b.b : b.a; if (!from.has(o)) { from.set(o, k); queue.push(o); } }
  const path: number[] = [];
  for (let k = end; k >= 0; k = from.get(k) ?? -1) path.unshift(k);
  const out = new Map<number, [number, number]>(path.map((k, i) => [k, [path.length > 1 ? i / (path.length - 1) / 2 - 0.25 : 0, 0]]));
  const beside = new Map<number, number>();
  for (const k of queue) {
    if (out.has(k)) continue;
    const p = from.get(k)!, n = beside.get(p) ?? 0, [s, t] = out.get(p)!;
    beside.set(p, n + 1);
    out.set(k, [s + 0.05 * n, t + (t < 0 || (!t && n % 2) ? -0.25 : 0.25)]);
  }
  return g.atoms.map((_, k) => { const [s, t] = out.get(k) ?? [0, 0]; return [s, t * side]; });
}

/**
 * The side of a bend `from`–`at`–`to` on the page its outer edge is on: 1 left of the way from `from` to `to`, as for three in a line, −1 right of it.
 * What a label there has beside its chain, the OH of CH(OH)CH2, goes on it, so that a drawing and its mirror image are mirror images.
 */
export function bendSide(from: { x: number; y: number }, at: { x: number; y: number }, to: { x: number; y: number }): 1 | -1 {
  const ux = at.x - from.x, uy = at.y - from.y, vx = to.x - at.x, vy = to.y - at.y;
  // (measured at the bend itself, so one bond longer than the other doesn't make a bend pass for a straight line, nor the way it is read;
  // a straight line is one to about half a degree, which the rounding of places in a file stays well within)
  return vx * uy - vy * ux > (vx * ux + vy * uy > 0 ? 0.01 : 0) * Math.hypot(ux, uy) * Math.hypot(vx, vy) ? -1 : 1;
}

/**
 * Where the group of a label with three bonds all round it goes (the Me of CMe), as the hydrogen of CH there: behind the three, which is next to
 * the wedge from it (or the one bond unlike the other two) for a reader that goes round the bonds (IUPAC 2006 recommendations, ST-1.1.10). Null where the bonds leave
 * half the page or more free, and the group goes there, or none is a wedge.
 */
function besideWedge(doc: Doc, id: number, moves?: ReadonlyMap<number, { x: number; y: number }>, metal?: HeldAt): { x: number; y: number } | null {
  const lines = marksAround(doc, id, moves, metal);
  if (!lines) return null;
  const kept = keptMark(lines);
  const gaps = lines.map((l, i) => (lines[(i + 1) % 3].ang - l.ang + 2 * Math.PI) % (2 * Math.PI));
  if (gaps.some((v) => v > Math.PI - 0.02)) return null;
  const w = lines.findIndex((l) => l.bid === kept);
  if (w < 0) return null;
  const after = gaps[w], before = gaps[(w + 2) % 3], ang = after >= before ? lines[w].ang + after / 2 : lines[w].ang - before / 2;
  return { x: Math.cos(ang), y: Math.sin(ang) };
}

/**
 * Which way from a label with two bonds or more the one group on its first atom goes in a file (y up), so that Expand Label draws it on the same side of
 * its bonds and a wedge there says the same R or S; null where its bonds leave none.
 */
export function groupSide(doc: Doc, id: number): { x: number; y: number } | null {
  const at = doc.atoms.get(id)!, ends = sideBonds(doc, id).map((bid) => { const b = doc.bonds.get(bid)!; return doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!; });
  const x = ends.reduce((t, e) => t + at.x - e.x, 0) / ends.length, y = ends.reduce((t, e) => t + e.y - at.y, 0) / ends.length;
  return (ends.length > 2 ? besideWedge(doc, id) : null) ?? (Math.hypot(x, y) > 1e-6 ? { x, y } : null);
}
/** Whether these two bonds of an atom are in a straight line. */
function inLine(doc: Doc, id: number, bids: readonly number[]): boolean {
  if (bids.length !== 2) return false;
  const at = doc.atoms.get(id)!, [p, r] = bids.map((bid) => { const b = doc.bonds.get(bid)!; return doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!; });
  const cross = (p.x - at.x) * (r.y - at.y) - (p.y - at.y) * (r.x - at.x);
  return Math.abs(cross) < 0.05 * Math.hypot(p.x - at.x, p.y - at.y) * Math.hypot(r.x - at.x, r.y - at.y);
}
/**
 * The wedges from a label with one group on its first atom that a file of it leaves out: with three bonds, all but the one kept of several that agree
 * (keptMark), and all that contradict each other; with two in a straight line, any. None of a metal's (element `z`), which say what is in front.
 */
export function extraMarks(doc: Doc, id: number, z: number): number[] {
  if (isMetal(z)) return [];
  const two = sideBonds(doc, id);
  if (inLine(doc, id, two)) return two.filter((bid) => wedgeEnd(doc, doc.bonds.get(bid)!)?.at === id);
  const lines = sideBonds(doc, id).every((bid) => doc.bonds.get(bid)!.order === 1) ? marksAround(doc, id) : null, kept = lines && keptMark(lines);
  return (lines ?? []).filter((l) => l.up && l.bid !== kept).map((l) => l.bid);
}
/**
 * The bonds of an atom that take a side round it: not a hydrogen or ionic one, nor one from a later atom of its label, the O of CHOH on Pd, nor a
 * dative or partial one at a label's carbon: where the metal stands doesn't say which side the OH is on.
 */
export const sideBonds = (doc: Doc, id: number): number[] => {
  const a = doc.atoms.get(id)!, drawn = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => b.display !== 'hydrogen' && b.display !== 'ionic');
  if (!a.label || drawn.length < 2) return drawn.map((b) => b.id);
  const ch = (b: Bond) => (b.a1 === id ? b.beginAttach : b.endAttach);
  if (!drawn.some((b) => outsideValence(b) || ch(b))) return drawn.map((b) => b.id);
  const own = valenceOfBonds(drawn.filter((b) => !outsideValence(b)).map((b) => b.order)), text = !groupBeyondText(a) && !labelBridge(doc, a);
  const carbon = atomLabelGraph(a, own)?.atoms[0].z === 6;
  return drawn.filter((b) => {
    if (outsideValence(b) && (carbon || (b.a1 === id && arrowStart(doc, b)))) return false;
    const at = text ? ch(b) : undefined;
    return !at || !labelJoinAt(a.label!, own, at, joinValence(b), otherIsMetal(doc, b, id)).k;
  }).map((b) => b.id);
};

/** A bond at an atom: its direction on the page (y up), and 1 for a wedge from the atom, −1 for a hash, 0 for any other line. `first`: a phosphorus's or sulfur's to its metal, whose mark goes before the others. */
interface Mark { bid: number; ang: number; up: number; first?: boolean }

/** The three bonds of an atom going round it, hydrogen and ionic ones aside, or null for one with more or fewer. `metal`: which way one that was left out went, and its wedge or hash (Held). */
function marksAround(doc: Doc, id: number, moves?: ReadonlyMap<number, { x: number; y: number }>, metal?: HeldAt): Mark[] | null {
  const at = moves?.get(id) ?? doc.atoms.get(id)!, adj = sideBonds(doc, id);
  if (adj.length + (metal ? 1 : 0) !== 3) return null;
  const donor = PYRAMIDAL.has(atomLabelGraph(doc.atoms.get(id)!, adj.length)?.atoms[0]?.z ?? 0);
  const lines = adj.map((bid): Mark => {
    const b = doc.bonds.get(bid)!, n = b.a1 === id ? b.a2 : b.a1, p = moves?.get(n) ?? doc.atoms.get(n)!, end = wedgeEnd(doc, b);
    return { bid, ang: Math.atan2(at.y - p.y, p.x - at.x), up: end?.at !== id ? 0 : end.up ? 1 : -1, first: donor && isMetalAtom(doc.atoms.get(n)!) };
  });
  if (metal) lines.push({ bid: -1, first: donor, ang: Math.atan2(-metal.y, metal.x), up: metal.mark === 1 ? 1 : metal.mark ? -1 : 0 });
  return lines.sort((p, q) => p.ang - q.ang);
}

/** The hand that one mark of three bonds gives, 1 or −1. */
function turnOf(lines: readonly Mark[], m: Mark): number {
  // (which way round the three go, seen from in front, with that one toward the reader: the other two counterclockwise, or clockwise where they
  // are half a turn apart or more, as the arms of a T are)
  const i = lines.indexOf(m), q = lines[(i + 1) % 3], r = lines[(i + 2) % 3], gap = (r.ang - q.ang + 2 * Math.PI) % (2 * Math.PI);
  return gap < Math.PI - 1e-3 ? m.up : -m.up;
}

/**
 * Of the wedges and hashes from an atom with three bonds drawn, the one to write: the first, where each says the same on its own about the hydrogen
 * or group not drawn there. A reader takes several of them with a fourth bond for something else: two wedges and the Me of CMe are not two wedges
 * and the H of CH. Null where they contradict each other (a wedge and a hash all round, or a wedge on the middle and on the outer bond of a T),
 * which says nothing.
 */
function keptMark(lines: readonly Mark[]): number | null {
  const marked = lines.filter((l) => l.up), metal = marked.find((l) => l.first);
  // (the metal's says it alone, with the three others round it as drawn wherever the label's own group is; the rest would be read by where that is)
  if (metal) return metal.bid;
  return marked.length && marked.every((m) => turnOf(lines, m) === turnOf(lines, marked[0])) ? marked[0].bid : null;
}

/** A label's atoms as laid out, turned about the first so that the bonds from it to the others point, taken together, along `away`. */
function turnedAway(g: MiniGraph, laid: { x: number; y: number }[], away: { x: number; y: number }): { x: number; y: number }[] {
  const o = laid[0];
  let x = 0, y = 0;
  for (const b of g.bonds) if (b.a === 0 || b.b === 0) { const p = laid[b.a === 0 ? b.b : b.a], d = Math.hypot(p.x - o.x, p.y - o.y) || 1; x += (p.x - o.x) / d; y += (p.y - o.y) / d; }
  if (Math.hypot(x, y) < 1e-6) return laid;
  const turn = (Math.atan2(away.y, away.x) - Math.atan2(y, x)) * 180 / Math.PI;
  return laid.map((p) => turnAbout(p, o, turn));
}

/**
 * Places for a label's atoms in a file, in bond lengths with y upwards: the first atom (the one
 * bonded to the rest) at (x0, y0) and the others drawn out as Clean Up Structure draws them
 * (regular rings, chains zig-zagging at 120°, bonds one bond length), turned so the group lies
 * along `away`, which points away from the atoms the label is bonded to.
 */
export function layOutGroup(g: MiniGraph, x0: number, y0: number, away: { x: number; y: number }): { x: number; y: number }[] {
  const n = g.atoms.length;
  if (n <= 1) return [{ x: x0, y: y0 }];
  const pos = laidOut.get(g) ?? standingGroup(g);
  laidOut.set(g, pos);
  // turned so the stand-in lies behind the first atom, opposite `away`
  const turn = Math.atan2(away.y, away.x) - Math.atan2(pos[0].y - pos[n].y, pos[0].x - pos[n].x);
  const c = Math.cos(turn), s = Math.sin(turn);
  return pos.slice(0, n).map((p) => { const dx = p.x - pos[0].x, dy = p.y - pos[0].y; return { x: x0 + dx * c - dy * s, y: y0 + dx * s + dy * c }; });
}

/** The places standingGroup gave, by group: many atoms of a drawing can have the same one. */
const laidOut = new WeakMap<MiniGraph, readonly { x: number; y: number }[]>();

/** A group's atoms laid out at bond length about its first, and last the place of the atom it is bonded to. */
function standingGroup(g: MiniGraph): readonly { x: number; y: number }[] {
  const n = g.atoms.length;
  // A first guess: each part of the group (a salt has two) as a tree from its first atom, then
  // cleaned up. The rest of the structure is stood in for by one more atom bonded to the first
  // (index n, the guess's start), so the group's bonds leave the first atom at even angles to it.
  const adj: number[][] = [...g.atoms.map(() => [] as number[]), [0]];
  adj[0].push(n);
  for (const b of g.bonds) { adj[b.a].push(b.b); adj[b.b].push(b.a); }
  const guess = [...g.atoms.map(() => ({ x: 0, y: 0 })), { x: -1, y: 0 }];
  const dir = guess.map(() => 0);
  const seen = new Set<number>([n]);
  let right = 0;
  for (let root = 0; root < n; root++) {
    if (seen.has(root)) continue;
    seen.add(root);
    guess[root] = { x: root === 0 ? 0 : right + 1.5, y: 0 };
    const queue = [root];
    while (queue.length) {
      const u = queue.shift()!;
      const next = adj[u].filter((v) => !seen.has(v));
      next.forEach((v, i) => {
        seen.add(v);
        const ang = dir[u] + (next.length === 1 ? (u % 2 ? 1 : -1) * Math.PI / 6 : (i - (next.length - 1) / 2) * (Math.PI / 3));
        dir[v] = ang;
        guess[v] = { x: guess[u].x + Math.cos(ang), y: guess[u].y + Math.sin(ang) };
        queue.push(v);
      });
    }
    right = maxOf(guess.map((p) => p.x));
  }
  let pos: { x: number; y: number }[] = guess;
  try {
    const clean = cleanUp(guess.map((p) => ({ ...p })), [...g.bonds.map((b) => [b.a, b.b, b.order] as [number, number, number]), [0, n, 1]], 1);
    if (clean.length === n + 1 && clean.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))) pos = clean;
  } catch { /* keep the guess */ }
  return pos;
}

/** The and/or group numbers of a drawing's Rac and Rel flagged structures, numbered across it (toMolfile). */
type AcrossRanks = { rank: { and: Map<number, number>; or: Map<number, number> }; top: { and: number; or: number } };
// (by version and Doc.restores: a version put back by restoreVersion can come round again for another drawing)
const acrossKept = new WeakMap<Doc, { version: number; restores: number; owners: unknown; ranks: AcrossRanks }>();
/** The ranks kept for this drawing, unchanged since, and these flag owners (the same object), if any. */
function acrossOf(drawing: Doc, owners: unknown): AcrossRanks | undefined {
  const k = acrossKept.get(drawing);
  return k && owners !== undefined && k.version === drawing.version && k.restores === drawing.restores && k.owners === owners ? k.ranks : undefined;
}
function keepAcross(drawing: Doc, owners: unknown, ranks: AcrossRanks): AcrossRanks {
  if (owners !== undefined) acrossKept.set(drawing, { version: drawing.version, restores: drawing.restores, owners, ranks });
  return ranks;
}

/** A fiftieth of a bond: a stereocentre's bond shorter in the page, or its bonds nearer a line, can't be read at all. */
const UNREAD = 0.02;

/** Whether the end `e` of a double bond to `far` has two groups, both drawn on one side of the bond's line (a twentieth of a bond or more off it). */
function bothOneSide(atoms: readonly MAtom[], beside: ReadonlyMap<number, number[]>, e: number, far: number): boolean {
  // (one with more bonds than two and this one isn't gone through, for each of its bonds)
  if (beside.get(e)?.length !== 3) return false;
  const u = { x: atoms[far].x - atoms[e].x, y: atoms[far].y - atoms[e].y }, l = Math.hypot(u.x, u.y);
  const on = (beside.get(e) ?? []).filter((k) => k !== far);
  if (on.length !== 2 || !(l > 0)) return false;
  const [p, q] = on.map((k) => { const o = atoms[k], x = o.x - atoms[e].x, y = o.y - atoms[e].y; return (u.x * y - u.y * x) / (l * (Math.hypot(x, y) || 1)); });
  return p * q > 0 && Math.min(Math.abs(p), Math.abs(q)) >= 0.05;
}

/**
 * Double bonds whose atoms have depth (a drawing in perspective: turned in 3-D, or a chain beside a
 * ring drawn as a chair or boat) say E or Z by where their atoms are in 3-D, which a turn keeps.
 * Their 2-D picture doesn't always: seen edge-on its four atoms fall almost in a line. Where the
 * written picture can't tell (a neighbour, or the bond itself, in line), a branch on one end is
 * turned about that end (a rigid turn in the page, which changes no configuration in it) to the
 * side its depths give. Where the picture can tell, it is what the engine reads, so a group moved
 * across by hand changes E or Z as it shows. Where no branch can be turned and the picture can't
 * be read, the bond is written either (stereo 3), not E or Z perhaps the wrong way round. Only the molfile's coordinates move (the
 * engine's, and a saved or copied one alike); the drawing is as it was.
 */
function keepDepthDoubles(doc: Doc, inSet: Set<number>, atoms: MAtom[], bonds: MBond[], attach: Map<number, number>): void {
  let deep = false;
  for (const id of inSet) if (doc.atoms.get(id)?.depth !== undefined) { deep = true; break; }
  if (!deep) return;
  const at3 = (id: number): V3 | null => { const a = doc.atoms.get(id); return a && a.depth !== undefined ? spaceOf(a) : null; };
  // the double bonds written with no stereo mark (read from the picture), by their atoms
  const pairKey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  const plainDoubles = new Set<string>();
  for (const w of bonds) if (w.order === 2 && w.stereo === 0) plainDoubles.add(pairKey(w.a, w.b));
  let adj: number[][] | null = null;
  const nbrsOf = (k: number) => {
    if (!adj) {
      adj = atoms.map(() => []);
      for (const b of bonds) if (b.a < atoms.length && b.b < atoms.length) { adj[b.a].push(b.b); adj[b.b].push(b.a); }
    }
    return adj[k];
  };
  // the atoms on n's side of the bond e–n, or null when they reach e another way (a ring)
  const branch = (e: number, n: number): number[] | null => {
    const seen = new Set([n]);
    const todo = [n];
    while (todo.length) {
      const k = todo.pop()!;
      for (const o of nbrsOf(k)) {
        if (o === e) { if (k === n) continue; return null; }
        if (!seen.has(o)) { seen.add(o); todo.push(o); }
      }
    }
    return [...seen];
  };
  const move = (k: number, x: number, y: number) => { atoms[k] = { ...atoms[k], x, y }; };
  // the stereocentres (the narrow end of a wedge or hash)
  const stereoAt = new Set<number>();
  for (const w of bonds) if (w.order === 1 && (w.stereo === 1 || w.stereo === 6)) stereoAt.add(w.a);
  // `forced`: a last try, which moves a stereocentre whose picture can't be read at all (its bonds
  // in a line, or one of no length, as a drawing turned exactly edge-on has them), and gathers such
  // centres in `unread`, written with no wedge: read by the molfile's rounding they would come out
  // either way, so they are given as not known rather than perhaps the wrong way round
  let forced = false;
  const unread = new Set<number>();
  // n's branch moved out along e→n to a bond length from e (a bond seen end-on, its atoms one
  // over the other): the bond keeps its direction in the page, so a stereocentre at n reads as it
  // did. false when the bond has no direction left to keep and a stereocentre is on it.
  const lengthen = (e: number, n: number, part: number[]): boolean => {
    const dx = atoms[n].x - atoms[e].x, dy = atoms[n].y - atoms[e].y, len = Math.hypot(dx, dy);
    if (len >= 0.3) return true;
    // (under the molfile's rounding a bond has no direction to keep, and a stereocentre on it
    // would read by that rounding)
    if (len < 1e-3) {
      const on = [e, n].filter((k) => stereoAt.has(k));
      if (on.length && !forced) return false;
      for (const k of on) unread.add(k);
    }
    const [ux, uy] = len < 1e-3 ? [1, 0] : [dx / len, dy / len];
    const mx = atoms[e].x + ux - atoms[n].x, my = atoms[e].y + uy - atoms[n].y;
    for (const k of part) move(k, atoms[k].x + mx, atoms[k].y + my);
    return true;
  };
  // which side of the line P→Q the atom x (bonded to the end e) is on in the picture: + or −, 0
  // in line with it (as the engine can't read it)
  const side = (P: number, Q: number, e: number, x: number) => {
    const dx = atoms[Q].x - atoms[P].x, dy = atoms[Q].y - atoms[P].y, ex = atoms[x].x - atoms[e].x, ey = atoms[x].y - atoms[e].y;
    const l = Math.hypot(dx, dy) * Math.hypot(ex, ey);
    if (!l) return 0;
    const s = (dx * ey - dy * ex) / l;
    return Math.abs(s) < IN_LINE_SINE ? 0 : Math.sign(s);
  };
  // a stereocentre whose picture can't be read at all (a bond to it of almost no length in the page,
  // or its bonds all in a line, within a fiftieth of a bond): turned, the molfile's rounding could
  // read it the other way round. Any other turns rigidly with its branch and reads as it did.
  // (The bond to e, about which the branch turns, is lengthened along itself: not counted short.)
  const shaky = (e: number, k: number): boolean => {
    if (!stereoAt.has(k)) return false;
    const dirs = nbrsOf(k).map((o) => [atoms[o].x - atoms[k].x, atoms[o].y - atoms[k].y]);
    if (nbrsOf(k).some((o, i) => o !== e && Math.hypot(dirs[i][0], dirs[i][1]) < UNREAD)) return true;
    return dirs.every(([x, y]) => dirs.every(([u, v]) => Math.abs(x * v - y * u) < UNREAD * Math.hypot(x, y) * Math.hypot(u, v)));
  };
  // a branch may be moved: none of its stereocentres unreadable, or (forced) those noted as such
  const free = (e: number, part: number[]): boolean => {
    const bad = part.filter((k) => shaky(e, k));
    if (bad.length && !forced) return false;
    for (const k of bad) unread.add(k);
    return true;
  };
  // turn n's branch rigidly about the end e so the bond e–n is 120° from e's partner, on side `want`
  const place = (P: number, Q: number, e: number, n: number, want: number): boolean => {
    if (side(P, Q, e, n) === want) return true;
    // (n's branch turned about e; or, where it holds a stereocentre whose picture can't be read,
    // the rest turned about e instead (the double bond's other end with all on it), which leaves
    // that centre's picture as it is; review of #795)
    const own = branch(e, n);
    const noted = [...unread];
    const undo = (was: MAtom[]) => { restore(was); unread.clear(); for (const k of noted) unread.add(k); };
    if (own) {
      const was = atoms.slice();
      if (free(e, own) && lengthen(e, n, own) && turnTo(P, Q, e, n, own, want)) return true;
      undo(was);
    }
    const rest = branch(n, e)?.filter((k) => k !== e);
    if (rest) {
      const was = atoms.slice();
      if (free(n, rest) && lengthen(n, e, [e, ...rest]) && turnTo(P, Q, e, n, rest, want)) return true;
      undo(was);
    }
    return false;
  };
  // the atoms `part` turned rigidly about e, so the bond e–n is 120° from e's partner on the double
  // bond, with n on side `want` of the line P→Q (n in `part`, or e's partner and the line with it)
  const turnTo = (P: number, Q: number, e: number, n: number, part: number[], want: number): boolean => {
    const partner = e === P ? Q : P;
    const ox = atoms[e].x, oy = atoms[e].y;
    const was = part.map((k) => atoms[k]);
    const moved = part.includes(n);
    for (const turn of [2 * Math.PI / 3, -2 * Math.PI / 3]) {
      const base = Math.atan2(atoms[partner].y - oy, atoms[partner].x - ox);
      const now = Math.atan2(atoms[n].y - oy, atoms[n].x - ox);
      const by = moved ? base + turn - now : now - turn - base;
      const c = Math.cos(by), sn = Math.sin(by);
      for (const k of part) {
        const x = atoms[k].x - ox, y = atoms[k].y - oy;
        move(k, ox + x * c - y * sn, oy + x * sn + y * c);
      }
      if (side(P, Q, e, n) === want) return true;
      part.forEach((k, i) => { atoms[k] = was[i]; });
    }
    return false;
  };
  // is this atom in a chair or boat (puckered in 3-D)?
  const puckeredAt = new Map<number, boolean>();
  const puckered = (id: number): boolean => puckeredSixRing(doc, id, puckeredAt);
  const restore = (was: MAtom[]) => { for (let k = 0; k < was.length; k++) atoms[k] = was[k]; };
  const seen = new Set<number>();
  for (const id of inSet) for (const bid of doc.adj.get(id) ?? []) {
    if (seen.has(bid)) continue;
    seen.add(bid);
    const b = doc.bonds.get(bid);
    if (!b || b.order !== 2 || b.display === 'wavy' || outsideValence(b) || !inSet.has(b.a1) || !inSet.has(b.a2)) continue;
    const P = attach.get(b.a1), Q = attach.get(b.a2);
    if (P === undefined || Q === undefined || !plainDoubles.has(pairKey(P, Q))) continue;
    // each end's other neighbours, as drawn (the first, by id, the one read in 3-D)
    const others = (end: number, partner: number) => (doc.adj.get(end) ?? []).map((x) => doc.bonds.get(x)!)
      .filter((x) => !outsideValence(x)).map((x) => (x.a1 === end ? x.a2 : x.a1)).filter((o) => o !== partner && inSet.has(o) && attach.has(o)).sort((x, y) => x - y);
    const o1 = others(b.a1, b.a2), o2 = others(b.a2, b.a1);
    if (!o1.length || !o2.length || o1.length > 2 || o2.length > 2) continue;
    const pts = [b.a1, b.a2, o1[0], o2[0]].map(at3);
    if (pts.some((v) => !v)) continue;
    // (a drawing all at one depth is flat: its picture says what its depths do)
    if (pts.every((v) => Math.abs(v![2] - pts[0]![2]) < 1e-6)) continue;
    // (a picture that can be read is what the engine is shown, so a group moved across by hand
    // changes E or Z as it shows: a drawing turned flat has its double bonds flat in 3-D, whose
    // picture can only mislead seen edge-on. Not beside a ring drawn as a chair or boat (puckered
    // in 3-D, turned or not), whose depths tilt the bond to the ring out of the double bond's
    // plane, so its picture can tell the other way round at a turn that shows it nearly edge-on;
    // review of #795)
    const endOn = Math.hypot(atoms[Q].x - atoms[P].x, atoms[Q].y - atoms[P].y) < 0.3;
    // (nor an end with both its groups on one side of the line)
    const across = (e: number, on: number[]) => on.length < 2 || side(P, Q, e, attach.get(on[0])!) !== side(P, Q, e, attach.get(on[1])!);
    if (!endOn && across(P, o1) && across(Q, o2) && o1.every((o) => side(P, Q, P, attach.get(o)!)) && o2.every((o) => side(P, Q, Q, attach.get(o)!))
      && ![b.a1, b.a2, ...o1, ...o2].some(puckered)) continue;
    const want = cisTrans3d(pts[0]!, pts[1]!, pts[2]!, pts[3]!);
    if (!want) continue;
    const was = atoms.slice();
    // one end's first neighbour kept on its side (or given one, when it lies in line with the
    // bond), its second one across from it, and the other end's put to match: from either end,
    // all or nothing
    const from = (e: number, partner: number, mine: number[], theirs: number[]): boolean => {
      const E = attach.get(e)!, R = attach.get(partner)!;
      const s = side(P, Q, E, attach.get(mine[0])!) || 1;
      const t = want === 'c' ? s : -s;
      return place(P, Q, E, attach.get(mine[0])!, s) && (mine.length < 2 || place(P, Q, E, attach.get(mine[1])!, -s))
        && place(P, Q, R, attach.get(theirs[0])!, t) && (theirs.length < 2 || place(P, Q, R, attach.get(theirs[1])!, -t));
    };
    // (the bond itself seen end-on: one end's side moved out to a bond length, along the bond as
    // it is in the page; the other end's where the first holds a stereocentre)
    const apart = (): boolean => {
      if (!endOn) return true;
      const q = branch(P, Q);
      if (q && lengthen(P, Q, q)) return true;
      restore(was);
      const p = branch(Q, P);
      return !!p && lengthen(Q, P, p);
    };
    // (each end's neighbours then read as wanted, or nothing is moved)
    const done = () => {
      const s1 = side(P, Q, P, attach.get(o1[0])!), s2 = side(P, Q, Q, attach.get(o2[0])!);
      return !!s1 && s2 === (want === 'c' ? s1 : -s1) && (o1.length < 2 || side(P, Q, P, attach.get(o1[1])!) === -s1)
        && (o2.length < 2 || side(P, Q, Q, attach.get(o2[1])!) === -s2);
    };
    const attempt = (): boolean => {
      unread.clear();
      if (!apart()) return false;
      const turned = atoms.slice(), noted = [...unread];
      if (from(b.a1, b.a2, o1, o2) && done()) return true;
      restore(turned);
      unread.clear();
      for (const k of noted) unread.add(k);
      return from(b.a2, b.a1, o2, o1) && done();
    };
    forced = false;
    let placed = attempt();
    if (!placed) {
      restore(was);
      forced = true;
      placed = attempt();
      forced = false;
    }
    if (placed) {
      for (const w of bonds) if (unread.has(w.a) && w.order === 1 && (w.stereo === 1 || w.stereo === 6)) w.stereo = 0;
      for (const k of unread) stereoAt.delete(k);
      continue;
    }
    // (no branch could be turned to its side, as when rings hold the neighbours: a picture that can
    // be read is left as it is, as the engine was shown it before; one that can't (in line) would
    // be read by the molfile's rounding, so the bond is written either, rather than E or Z perhaps
    // the wrong way round)
    restore(was);
    if (endOn || [...o1, ...o2].some((o, i) => !side(P, Q, i < o1.length ? P : Q, attach.get(o)!))) {
      for (const w of bonds) if (w.order === 2 && pairKey(w.a, w.b) === pairKey(P, Q)) w.stereo = 3;
    }
  }
}

/** The isocyanides joined to each main-group metal of a label's graph by an ordinary bond, M–C⁻≡N⁺, by the metal's place in it. */
function isocyanidesOn(g: MiniGraph): number[] {
  const on = g.atoms.map(() => 0);
  if (!g.atoms.some((a) => ADDUCT_MOST[a.z] !== undefined)) return on;
  const carbons = new Set(g.bonds.flatMap((b) => (b.order !== 3 ? [] : [[b.a, b.b], [b.b, b.a]].filter(([c, n]) => g.atoms[c].z === 6 && g.atoms[c].charge === -1 && g.atoms[n].z === 7 && g.atoms[n].charge === 1).map(([c]) => c))));
  for (const b of g.bonds) for (const [m, c] of [[b.a, b.b], [b.b, b.a]]) if (b.order === 1 && carbons.has(c) && ADDUCT_MOST[g.atoms[m].z] !== undefined) on[m]++;
  return on;
}

/** The metals the chemistry engine (RDKit) has a highest valence for, coordination bonds to the metal counted, past which it can't read a structure: beryllium, aluminum, gallium, indium, cesium, lead and bismuth. */
const ENGINE_MOST: Readonly<Record<number, number>> = { 4: 2, 13: 3, 31: 3, 49: 3, 55: 1, 82: 4, 83: 5 };

/** ENGINE_MOST for an ion of the metal: one more for each −; of the cations, only those RDKit has a highest number for. Undefined where it has none. */
const ENGINE_MOST_CATION: Readonly<Record<number, Readonly<Record<number, number>>>> = { 4: { 2: 0 }, 13: { 3: 0 }, 55: { 1: 6, 2: 5, 3: 6 }, 83: { 1: 4 } };
const engineMost = (z: number, charge: number): number | undefined => (ENGINE_MOST[z] === undefined ? undefined : charge > 0 ? ENGINE_MOST_CATION[z]?.[charge] : ENGINE_MOST[z] - charge);

/** The most bonds, coordination bonds counted, RDKit reads on a neutral atom of each main-group metal a label's donors can take past it (its atomic_data.cpp valence lists): beryllium, aluminum, gallium, indium, tin and lead (not bismuth, whose BiCl3(THF)3 RDKit refuses either way: three charges or six bonds). */
export const ADDUCT_MOST: Readonly<Record<number, number>> = { 4: 2, 13: 3, 31: 3, 49: 3, 50: 4, 82: 4 };

/** The same for their cations, by charge, where RDKit has a highest number of bonds for one: it counts an ion as the element with as many electrons, Be²⁺ as helium. */
const ADDUCT_MOST_CATION: Readonly<Record<number, Readonly<Record<number, number>>>> = { 4: { 2: 0 }, 13: { 3: 0 }, 50: { 1: 3 } };

/** The most bonds RDKit reads on one of these metals with a charge: one more for each −, as many as it is given on most cations. */
const adductMost = (z: number, charge: number): number => (charge > 0 ? ADDUCT_MOST_CATION[z]?.[charge] ?? Infinity : ADDUCT_MOST[z] - charge);

/**
 * A file's adduct written in one label, AlCl3(OEt2), SnCl4(THF)2 or BeCl2(OEt2)2, whose metal has
 * its full number of bonds before its donors are counted: RDKit, and the programs built on it,
 * count a coordination bond toward the metal's valence and refuse the whole file. The donors' bonds
 * are written as ordinary ones instead, with the charges of an ate complex (Et2O⁺–Al⁻Cl3), as the
 * engine gets a donor drawn on aluminum: every reader takes these, and the label still comes back
 * by its superatom group. An ion's charge is kept in the sum: SnCl5(THF)− has Sn²⁻ and one O⁺, Be(H2O)4 2+ Be²⁻ and four.
 * An isocyanide's bond, M–C⁻≡N⁺, is a plain one already: only its − goes to the metal,
 * for the engine too (not `files`), where the other donors' bonds stay as they are. A metal with room (SnCl2(THF)2) keeps its coordination bonds, and so does
 * one with a coordination bond drawn on the page, from a THF label or atom: the file holds that as drawn, and
 * reopened it is the same drawing (no charge on either label).
 */
function labelAdductsAsAte(atoms: MAtom[], bonds: MBond[], drawnBonds: Iterable<readonly [number, number]>, files: boolean): void {
  // (the bonds of the page, from their two atoms: the rest are a label's own)
  const page = new Set<string>();
  for (const [a, b] of drawnBonds) page.add(`${a} ${b}`).add(`${b} ${a}`);
  const triple = new Set<number>();
  for (const b of bonds) if (b.order === 3) for (const [c, n] of [[b.a, b.b], [b.b, b.a]]) if (atoms[c].sym === 'C' && atoms[c].charge === -1 && atoms[n].sym === 'N' && atoms[n].charge === 1) triple.add(c);
  const at = new Map<number, { used: number; given: MBond[]; isocyanides: number[]; drawn: boolean }>();
  for (const b of bonds) for (const k of [b.a, b.b]) {
    if (ADDUCT_MOST[elementNumber(atoms[k].sym) ?? 0] === undefined) continue;
    const n = at.get(k) ?? { used: 0, given: [], isocyanides: [], drawn: false };
    const other = b.a === k ? b.b : b.a;
    if (b.order === 1 && triple.has(other) && !page.has(`${b.a} ${b.b}`)) n.isocyanides.push(other);
    if (b.order !== 9) n.used += b.order === 10 ? 0 : b.order === 4 ? 1.5 : b.order;
    else if (!files) continue;
    else if (b.b === k && !page.has(`${b.a} ${b.b}`) && !b.endpts) n.given.push(b);
    else n.drawn = true;
    at.set(k, n);
  }
  for (const [k, { used, given: donors, isocyanides, drawn }] of at) {
    let given = donors;
    const m = atoms[k], held = Math.max(used, m.val ?? 0);
    if (!(given.length + isocyanides.length) || drawn || held + given.length <= adductMost(elementNumber(m.sym)!, m.charge)) continue;
    // (an alkene or arene, AlCl3(cod), gives the pair of a C=C, not of the one carbon a file joins it by:
    // no plain bond says that, and a + there would take a hydrogen off it. It stands beside the metal, as dba does)
    const sideOn = new Set(given.filter((b) => atoms[b.a].sym === 'C' && !atoms[b.a].charge && atoms[b.a].rad !== 1));
    if (sideOn.size) {
      for (let i = bonds.length - 1; i >= 0; i--) if (sideOn.has(bonds[i])) bonds.splice(i, 1);
      given = given.filter((b) => !sideOn.has(b));
    }
    for (const b of given) {
      b.order = 1;
      const d = atoms[b.a];
      // (a carbene's pair is given: a C⁺ with three bonds, no carbene)
      atoms[b.a] = { ...d, charge: d.charge + 1, rad: d.rad === 1 ? 0 : d.rad, ...(d.val !== undefined ? { val: d.val + 1 } : {}) };
    }
    // (one that joins two metals gives its pair once)
    const own = isocyanides.filter((c) => atoms[c].charge === -1);
    for (const c of own) atoms[c] = { ...atoms[c], charge: atoms[c].charge + 1 };
    atoms[k] = { ...m, charge: m.charge - given.length - own.length, ...(m.val !== undefined ? { val: m.val + given.length } : {}) };
  }
}

/**
 * The same hydrides in the engine's molfile (PtH or RuH2 with drawn PPh3 labels): the engine counts
 * each coordination bond toward the valence of the metal it goes to, so the valence written for the
 * metal's hydrogens has those bonds added, or they would use it up and the hydride would be lost
 * from the formula, mass and SMILES. No atoms are added, so the engine's atoms stay the drawing's.
 */
function hydridesPastDonors(atoms: MAtom[], bonds: MBond[]): void {
  const at = new Map<number, { used: number; given: number }>();
  for (const b of bonds) {
    for (const k of [b.a, b.b]) {
      const z = atoms[k].val === undefined ? undefined : elementNumber(atoms[k].sym);
      if (z === undefined || z === 1 || hasImplicitH(z)) continue;
      const n = at.get(k) ?? { used: 0, given: 0 };
      if (b.order === 9) { if (b.b === k) n.given++; } else if (b.order !== 10) n.used += b.order === 4 ? 1.5 : b.order;
      at.set(k, n);
    }
  }
  for (const [k, { used, given }] of at) {
    const val = atoms[k].val!;
    // (14 is the highest valence a V2000 molfile can write: BIOVIA CTfile Formats, vvv; the engine refuses a
    // structure with more than its own highest on a few metals, which then is read without the hydrogen, as before)
    if (given && Math.round(val - used) > 0 && val + given <= (engineMost(elementNumber(atoms[k].sym)!, atoms[k].charge) ?? 14)) atoms[k] = { ...atoms[k], val: val + given };
  }
}

/**
 * A file's metal hydride in a label that also has coordination bonds to the metal (the H of
 * HCo(CO)4, RuH2(PPh3)4 or PtHCl(PPh3)2): its hydrogens are written as atoms of the label's group,
 * not as the metal's valence. Readers count a coordination bond toward the valence of the atom it
 * goes to or not (RDKit does, this program's reader doesn't), so a valence alone loses the
 * hydrogens in one of them; hydrogen atoms read the same in every reader, and inside the label's
 * superatom group they come back as the label. A one-atom label, PtH with a PPh3 label bonded to it,
 * gets a group of its own, the metal and its hydrogens (`labelOf`: a drawn atom's label), and a
 * text box's metal (none drawn) its hydrogens as atoms; outside review of PR #1232.
 */
function hydridesAsAtoms(atoms: MAtom[], bonds: MBond[], map: number[], inLabel: number[], sgroups: MSgroup[], labelOf: (id: number) => string | undefined): void {
  const n = atoms.length;
  // (each atom's bonds and group, found once, not by going through them all for each metal)
  const byAtom = new Map<number, MBond[]>();
  for (const b of bonds) for (const k of [b.a, b.b]) { const l = byAtom.get(k); if (l) l.push(b); else byAtom.set(k, [b]); }
  const groupOf = new Map<number, MSgroup>();
  for (const g of sgroups) for (const k of g.atoms) if (!groupOf.has(k)) groupOf.set(k, g);
  for (let i = 0; i < n; i++) {
    const t = atoms[i];
    const z = elementNumber(t.sym);
    // (tin too, whose hydrogens the engine works out itself, by a valence the donors' bonds count toward: SnH2(THF))
    if (t.val === undefined || z === undefined || z === 1 || (hasImplicitH(z) && z !== 50)) continue;
    const mine = byAtom.get(i) ?? [];
    if (!mine.some((b) => b.order === 9 && b.b === i)) continue;
    const used = mine.reduce((s, b) => s + (b.order === 9 || b.order === 10 ? 0 : b.order === 4 ? 1.5 : b.order), 0);
    const h = Math.round(t.val - used);
    // (at most eight, as the molfile reader takes)
    if (h <= 0 || h > 8) continue;
    // (a few main-group metals have a highest valence in RDKit, which the hydrogens and the coordination bonds
    // together would pass, and it would refuse the file: there the hydrogens stay the metal's valence)
    const most = engineMost(z, t.charge);
    if (most !== undefined && used + h + mine.filter((b) => b.order === 9 && b.b === i).length > most) continue;
    let sg = groupOf.get(i);
    const label = sg || map[i] < 0 ? undefined : labelOf(map[i]);
    if (!sg && label) { sg = { atoms: [i], label }; sgroups.push(sg); groupOf.set(i, sg); }
    if (!sg && map[i] >= 0) continue;
    const { val: _val, ...rest } = t;
    // (such a metal keeps its valence too, or RDKit would add hydrogens of its own up to one it knows)
    if (most === undefined && z !== 50) atoms[i] = rest;
    // (each hydrogen where it is farthest from the metal's other bonds and the hydrogens placed
    // before it, so it lands on no ligand's bond in a format that shows it as an atom)
    const taken = mine.map((b) => { const o = atoms[b.a === i ? b.b : b.a]; return Math.atan2(o.y - t.y, o.x - t.x); });
    const apart = (x: number, y: number): number => { const d = Math.abs(x - y) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d); };
    // bounded: h is at most 8, 24 directions tried for each
    for (let k = 0; k < h; k++) {
      let ang = Math.PI / 4, best = -1;
      for (let c = 0; c < 24; c++) {
        const a = Math.PI / 4 + (c * Math.PI) / 12;
        const gap = taken.length ? Math.min(...taken.map((x) => apart(a, x))) : Math.PI;
        if (gap > best + 1e-9) { best = gap; ang = a; }
      }
      taken.push(ang);
      if (sg) sg.atoms.push(atoms.length);
      inLabel.push(atoms.length);
      bonds.push({ a: i, b: atoms.length, order: 1, stereo: 0 });
      atoms.push({ sym: 'H', x: t.x + 0.6 * Math.cos(ang), y: t.y + 0.6 * Math.sin(ang), charge: 0, iso: 0 });
      map.push(-1);
    }
  }
}

/**
 * Drawn hydrogen atoms (an H on a wedge) moved after every other atom, in place. OpenChemLib
 * moves such "simple" hydrogens to the end of its atom list as it reads a molfile (swapping each
 * with the last heavy atom), so the 3-D models it builds would number their atoms differently
 * from the molfile, and a Newman projection or 3-D pose read back through `map` would put one
 * atom's label on another (an H written as CH3). With them already last, its numbering is the
 * molfile's. A simple hydrogen is OpenChemLib's: plain H (no charge or isotope) with at most one
 * single bond, not to a metal other than aluminum; any other H keeps its place.
 */
function hydrogensLast(atoms: MAtom[], bonds: MBond[], map: number[], inLabel: number[], generic: [number, string][], sgroups: MSgroup[], bondAt: Map<number, [number, number]>, typed: TypedAtoms[], contacts: { star: number }[], partials: [number, number][]): void {
  const n = atoms.length;
  const simple = atoms.map((a) => a.sym === 'H' && !a.charge && !a.iso && !a.alias);
  const degree = atoms.map(() => 0);
  for (const b of bonds) {
    degree[b.a]++; degree[b.b]++;
    for (const [x, y] of [[b.a, b.b], [b.b, b.a]]) {
      const z = elementNumber(atoms[y].sym);
      if (b.order !== 1 || (z !== undefined && isMetal(z) && z !== 13)) simple[x] = false;
    }
  }
  for (let i = 0; i < n; i++) if (degree[i] > 1) simple[i] = false;
  const order = [...atoms.keys()].filter((i) => !simple[i]);
  const firstH = order.length;
  // (one at a time, not spread into push: a structure can have more drawn H than the stack takes arguments)
  for (let i = 0; i < n; i++) if (simple[i]) order.push(i);
  if (order.every((old, i) => old === i) || firstH === n) return;
  const to = new Array<number>(n);
  order.forEach((old, i) => { to[old] = i; });
  const was = [...atoms], wasMap = [...map];
  order.forEach((old, i) => { atoms[i] = was[old]; map[i] = wasMap[old]; });
  for (const b of bonds) { b.a = to[b.a]; b.b = to[b.b]; if (b.endpts) b.endpts = b.endpts.map((k) => to[k]); }
  for (let k = 0; k < inLabel.length; k++) inLabel[k] = to[inLabel[k]];
  for (const g of generic) g[0] = to[g[0]];
  for (const [id, [p, q]] of bondAt) bondAt.set(id, [to[p], to[q]]);
  partials.forEach(([p, q], i) => { partials[i] = [to[p], to[q]]; });
  for (const t of typed) t.atoms = t.atoms.map((i) => to[i]);
  for (const c of contacts) c.star = to[c.star];
  for (const g of sgroups) g.atoms = g.atoms.map((k) => to[k]);
}
