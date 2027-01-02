// The document model: atoms, bonds, captions, arrows and shapes, with undo/redo and a
// spatial index for fast hit-testing. Every change goes through a transaction so it can
// be undone as one step.

import { spaceOf } from './chem/atom-place';
import type { SectionBreak, Embedded } from './document/document';
import { Vec, Rect, boundSweep, turnedCorners } from './geom';
import { DocStyle, ACS_1996 } from './style';
import { arrowPoints, boxOf, gluePoint, paintedBox, ELBOW_STUB, turnsIn } from './objects';
import { followPins, shiftArrowPins, shiftPin } from './chem/pins';
import { drawOutCutLabels, keepLabelEnds } from './chem/label-ends';
import { forgetGoneAtoms } from './chem/gone-atoms';
import { sigmaBonds } from './chem/orbital-follow';
import { SYMBOLS, nickelBeside } from './chem/elements';
import { hybridsOnPage, hybridsPlain } from './chem/hybrid';
import { inkPatch } from './design/ink';
import type { EnergyData } from './design/energy';
import type { NewmanData } from './design/newman';
import type { TorsionData } from './design/torsion';
import type { PlateData } from './design/plates';
import type { CdObject } from './io/chemdraw-objects';
import type { DiagramData } from './design/diagrams';
import type { SmartData } from './chem/smart-scheme';
import type { ChartBox } from './sheet/chart-box';
import { AROMATIC_CHALCOGENS, GROUP_LIKE, aromaticCarbonIon, givesPairToMetal, implicitHydrogens, isMetal, isMetalLabel, leadingMetal, metalBondRoom, negativeChargeSite, saturatedOnium, startsAsGroup } from './chem/elements';
import { atomLabelGraph, labelGraph, labelJoinAt, NICKNAMES, type MiniGraph } from './chem/labels';
import { aromaticBondInRing, forgetAromaticRings, ringAromatic, systemKekule } from './chem/aromatic';
import { labelCharge } from './label-charge';
import { layoutText, ASCENT, PPT_ASCENT, PPT_SINGLE, type Measure } from './text/layout';
import { arialWidth } from './text-metrics';
import { cisTrans3d } from './chem/perspective';
import { stereoAnchor, stereoSense } from './chem/stereo';
import { drawnHaptoKekule, type HaptoKekule } from './chem/hapto-kekule';

/**
 * 'dative' is a coordinate bond, drawn as an arrow from the donor (a1) to the acceptor (a2).
 * 'hollowWedge' and 'wavyWedge' have their narrow end at a1, as a wedge does. 'hydrogen' is a
 * hydrogen bond (dotted, a1 the H) and 'ionic' an ionic bond (dashed, a1 the positive end):
 * neither counts toward valence (ChemDraw's Order hydrogen and ionic).
 */
export type BondDisplay = 'solid' | 'wedge' | 'hashWedge' | 'hash' | 'bold' | 'dash' | 'wavy' | 'dative' | 'hollowWedge' | 'wavyWedge' | 'hydrogen' | 'ionic';

/** A partial bond (order 0.5), one forming or breaking in a transition state: drawn dashed. */
export const PARTIAL = 0.5;

/**
 * A bond that leaves both atoms' valences as they were: a dative bond (H3N→BF3) or a partial
 * bond in a transition state. Neither counts toward hydrogens, and neither goes to RDKit.
 */
/** Is the shape a chart drawn in a frame (an energy diagram, torsion chart, TLC plate, Newman projection or diagram), whose arrows are its own (Doc.chartArrowIds)? */
export function isChartFrame(s: Shape): boolean {
  return !!s.frame && !!(s.energy || s.torsion || s.plate || s.newman || s.diagram);
}

export function outsideValence(b: Pick<Bond, 'display' | 'order'>): boolean {
  return b.display === 'dative' || b.display === 'hydrogen' || b.display === 'ionic' || b.order === PARTIAL;
}

const N_FAMILY = new Set([7, 15, 33, 51]), S_FAMILY = new Set([16, 34, 52]), HALOGENS = new Set([17, 35, 53]);
/** The lone pairs an uncharged atom of group 15 to 17 has to give to an oxygen, by the valence it uses: an amine one, a thioether two, a sulfoxide S=O one, chlorine, bromine or iodine with one bond three, and one fewer for each two bonds more (none by an even number of bonds, which leaves a halogen an electron alone: O=Cl→O is no molecule). */
export const pairsToGive = (z: number, used: number): number =>
  N_FAMILY.has(z) ? (used <= 3 ? 1 : 0) : S_FAMILY.has(z) ? (used <= 2 ? 2 : used <= 4 ? 1 : 0) : HALOGENS.has(z) && used % 2 === 1 ? Math.max(0, (7 - used) / 2) : 0;

/**
 * Whether a drawn dative bond is an N-oxide's, a sulfoxide's, a perchlorate's or a phosphine oxide's or sulfide's, R3N→O:
 * from an atom of group 15 to 17 (or a label's, PPh3's P) with that pair to give, to an uncharged O, S or Se
 * with no ordinary bond, which the pair completes. It is the same bond as R3N⁺–O⁻, or perchlorate's Cl–O (seven valence
 * electrons on the halogen, as six on S) (IUPAC Red Book 2005, IR-4.6;
 * P-74.2.1 of the 2013 recommendations), so the oxygen has no hydrogens. The oxygen may give a pair of its own
 * to a metal, or have a hydrogen or ionic bond. `atom` and `bondsAt` look up the drawing's.
 */
export function oxideBond(b: Bond, atom: (id: number) => Atom | undefined, bondsAt: (id: number) => readonly Bond[]): boolean {
  if (b.display !== 'dative' || b.order !== 1) return false;
  const from = atom(b.a1), to = atom(b.a2);
  if (!from || !to || (to.z !== 8 && to.z !== 16 && to.z !== 34) || to.charge || to.radical || to.multi || to.group || (to.label && to.label.trim() !== SYMBOLS[to.z])) return false;
  if (from.multi || from.charge || from.radical) return false;
  // (a plain line from the oxygen to a metal is its lone pair given, as an amine's or a phosphine's is)
  const toMetal = (x: Bond) => x.order === 1 && isMetalAtom(atom(x.a1 === b.a2 ? x.a2 : x.a1));
  if (bondsAt(b.a2).some((x) => x !== b && ((!outsideValence(x) && !toMetal(x)) || x.order === PARTIAL || (x.display === 'dative' && x.a2 === b.a2)))) return false;
  const around = bondsAt(b.a1), given = around.filter((x) => x.display === 'dative' && x.a1 === b.a1);
  const own = around.filter((x) => !outsideValence(x)), half = own.filter((x) => x.order === 1.5).length;
  let used = own.reduce((t, x) => t + x.order, 0), z = from.z, gives = given.length;
  if (from.label && from.label.trim() !== SYMBOLS[z]) {
    // (a label by the atom the arrow starts from: its first, or a later one the arrow is attached to, the N of CH2NMe2)
    const at = oxideLabelAtom(b, from, Math.round(used)), g = atomLabelGraph(from, Math.round(used)), head = g?.atoms[at];
    if (!g || !head || head.charge || head.dummy || labelCharge(from.label)) return false;
    z = head.z;
    // (another atom of the label can have an oxide of its own, the two N of a diamine)
    gives = given.filter((x) => oxideLabelAtom(x, from, Math.round(used)) === at).length;
    // (its other bonds are on the first atom, but those attached to another: the CH2 of NMe2CH2)
    if (at || !from.group) used = own.filter((x) => {
      const meets = x.a1 === b.a1 ? x.beginAttach : x.endAttach;
      return (from.group || !meets ? 0 : labelJoinAt(from.label!, Math.round(used), meets, joinValence(x), false).k || 0) === at;
    }).reduce((t, x) => t + x.order, 0);
    used += (head.hCount ?? 0) + g.bonds.reduce((t, x) => t + (x.a === at || x.b === at ? x.order : 0), 0);
  }
  // (in a ring drawn with a circle a thiophene's S has two single bonds, and so has an N with a group on it; a
  // pyridine's N has a double one: Doc.valenceSum)
  if (half && (S_FAMILY.has(z) || used > 3)) used -= half / 2;
  return gives <= pairsToGive(z, used);
}
/**
 * Which atom of the label of `from`, read with `ext` other bonds, the arrow `b` of an oxide starts from: 0 is its first.
 * An arrow attached to no letter of the label whose first atom has no pair to give, the CH2 of Me2NCH2, starts from the
 * label's only atom of group 15 or 16 but oxygen, its N.
 */
function oxideLabelAtom(b: Bond, from: Atom, ext: number): number {
  if (!from.label || from.group) return 0;
  if (b.beginAttach) return labelJoinAt(from.label, ext, b.beginAttach, 0, false).k || 0;
  const atoms = atomLabelGraph(from, ext)?.atoms ?? [], gives = (m: { z: number; dummy?: boolean }) => !m.dummy && (N_FAMILY.has(m.z) || S_FAMILY.has(m.z));
  if (!atoms.length || atoms[0].z !== 6) return 0;
  const at = atoms.findIndex(gives);
  return at > 0 && !atoms.some((m, k) => k > at && gives(m)) ? at : 0;
}
/** Which atom of its label an oxide's arrow, one isOxideBond says yes to, starts from (oxideLabelAtom). */
export function oxideStart(doc: Doc, b: Bond): number {
  const from = doc.atoms.get(b.a1);
  return from ? oxideLabelAtom(b, from, Math.round([...(doc.adj.get(b.a1) ?? [])].map((x) => doc.bonds.get(x)!).reduce((t, x) => t + (outsideValence(x) ? 0 : x.order), 0))) : 0;
}
/** oxideBond in a drawing. */
export const isOxideBond = (doc: Doc, b: Bond): boolean =>
  b.display === 'dative' && oxideBond(b, (id) => doc.atoms.get(id), (id) => [...(doc.adj.get(id) ?? [])].map((x) => doc.bonds.get(x)!));

/**
 * The valence a bond takes from a label's atom it joins, for finding which atom of the label that
 * is (labelAtomAt): none for a dative, hydrogen, ionic or partial bond, one for an aromatic one,
 * else its order. (A metal's line to a donor atom of the label: labelJoinAt.)
 */
export function joinValence(b: Bond): number {
  if (outsideValence(b)) return 0;
  return b.order === 1.5 ? 1 : b.order;
}

/** Is the atom at the other end of bond b from atom `id` a metal, and `id` itself none (labelJoinAt's toMetal)? */
export function otherIsMetal(doc: { atoms: Map<number, Atom> }, b: Bond, id: number): boolean {
  return !isMetalAtom(doc.atoms.get(id)) && isMetalAtom(doc.atoms.get(b.a1 === id ? b.a2 : b.a1));
}

/** A bond drawn narrow at a1 and wide at a2: a wedge, hashed, hollow or wavy wedge. */
export function isWedge(d: BondDisplay): boolean {
  return d === 'wedge' || d === 'hashWedge' || d === 'hollowWedge' || d === 'wavyWedge';
}
/**
 * A wedge turned over to point the other way, as a mirror image needs to keep its stereocentres:
 * a wedge or a hollow wedge (read as a wedge, toward the viewer) becomes a hashed wedge, a hashed
 * wedge a wedge. Other bonds, a wavy wedge among them, stay as they are.
 */
export function turnedOverWedge(d: BondDisplay): BondDisplay {
  return d === 'wedge' || d === 'hollowWedge' ? 'hashWedge' : d === 'hashWedge' ? 'wedge' : d;
}
export type DoublePos = 'auto' | 'left' | 'right' | 'center';

/**
 * Marks what came from one ChemDraw object in a PowerPoint file (or was added to its structures):
 * saved to PowerPoint, things with the same id are written back as one ChemDraw object, which a
 * double-click in PowerPoint opens in ChemDraw. `prog` is the object's program name as PowerPoint
 * kept it (ChemDraw_x64.Document.6.0 for 64-bit ChemDraw).
 */
export interface OleMark {
  id: number;
  prog: string;
  /** Hidden in PowerPoint's Selection Pane: not drawn here, and saved back hidden. The same on every part of the object. */
  hidden?: boolean;
  /** Its name in PowerPoint's Selection Pane, where it was given one (not one PowerPoint made up, "Object 3"). */
  name?: string;
  /**
   * Made a plain structure (Convert ChemDraw Objects to Pictures, or one saved as a ChemDraw object only by
   * the setting): saved as structures are, not kept as a ChemDraw object; marked only to keep its name and Hide.
   */
  plain?: boolean;
}

/** A label that is one element with or without its hydrogens (N, NH2, H2N, OH); the match is the element. */
export const ELEMENT_WITH_H = /^(?:H\d*)?([A-Z][a-z]?)(?:H\d*)?$/;

export interface Atom {
  /** Auto-Animate Steps: things with the same piece number move as one piece in the slide show (and are one picture in PowerPoint). */
  piece?: number;
  /** Part of a ChemDraw object from PowerPoint: saved back to PowerPoint as that object, which opens in ChemDraw (OleMark). */
  ole?: OleMark;
  id: number;
  /** The group it belongs to (Format > Group); things with the same number move and select together. */
  grp?: number;
  /** Groups inside groups as ChemDraw keeps them (outermost first; grp is the first), for writing the nesting back. Set only when nested. */
  grpPath?: number[];
  /** Its group's name (Slides: PowerPoint's Selection Pane), the same on every member, where it was given one. */
  grpName?: string;
  /** Place in the drawing order set by Format > Order (higher is in front); not set keeps the usual layers (issue #406, editor/stacking.ts). */
  stack?: number;
  x: number;
  y: number;
  /** Atomic number; 6 for carbon. Ignored for display when `label` is set. */
  z: number;
  /** Text label for groups and abbreviations (e.g. "OMe", "Boc", "CO2Et"); null = automatic. */
  label: string | null;
  charge: number;
  isotope: number;
  /** Which way a text label runs from the atom: automatic, or forced to the left or right. */
  just: 'auto' | 'left' | 'right';
  /** Label text carried over from a file exactly as written (shown as-is). */
  fileLabel?: boolean;
  color?: string;
  /** Size relative to the document style (structures shrunk or enlarged in ChemDraw keep their own scale). */
  s?: number;
  /** The label's own face bits (1 bold, 96 formula) where they differ from the drawing's labelFace. */
  face?: number;
  /**
   * The label's own font where it isn't the drawing's (Home ▸ Font or Style panel ▸ Label font with
   * the structure picked; a ChemDraw label set in another font keeps it).
   */
  font?: string;
  /** The gap bonds keep from this atom's label, in points, where it isn't the document's scaled by `s` (ChemDraw's MarginWidth on an atom). */
  marginWidth?: number;
  /** A 3-D position kept from a file (ChemDraw's xyz on a structure built from a crystal file). */
  xyz?: [number, number, number];
  /**
   * How far towards the reader the atom lies, in drawing units, for an atom placed from a
   * drawing in perspective (a conformer template or a ring fused onto one): where two bonds
   * cross, it decides which is in front (crossing.ts layerByDepth).
   */
  depth?: number;
  /**
   * How far along the page the atom is drawn from its place in space, in a structure turned in 3-D: moved
   * so the bond between two labels shows (chem/bond-room.ts). x and y are where it is drawn; the next
   * turn starts from its place in space (chem/atom-place.ts). Only with a depth.
   */
  nudge?: { dx: number; dy: number };
  /** A contracted label: the group it stands for, as SMILES from the atom where it joins (Chemistry > Contract Label). */
  group?: string;
  /**
   * A ChemDraw label's own inner fragment (what the label stands for, as ChemDraw expands it), kept
   * as the file had it so a copy back to ChemDraw keeps it while the label is unchanged: the label
   * it belongs to, the node's NodeType (and GenericNickname), the fragment's XML, where the
   * atom was then (the fragment moves with it), and the atom's isotope and radical then (one
   * changed here since is changed in the fragment too).
   */
  cdxInner?: { label: string; type: string; nick?: string; xml: string; charge?: number; x?: number; y?: number; isotope?: number; radical?: Atom['radical'] };
  /**
   * Alt text for the whole structure this atom is in (Alt Text…), for people who can't see it:
   * kept on one of its atoms (see accessibility.ts). Saved as the description of the structure's
   * picture in Word and PowerPoint; a structure without it is described by its SMILES.
   */
  alt?: string;
  /** A carbon shown with its letter and hydrogens (CH3 at a chain end; ChemDraw's ShowTerminalCarbonLabels). */
  showCarbon?: boolean;
  /**
   * Typed on its own with the Text tool (N, NH2, OMe): shown and read just as written, with no
   * hydrogens it doesn't show and no "too few bonds" warning, until it is bonded; then a label
   * of one element (N, NH2) becomes automatic, its hydrogens worked out (Doc.addBond).
   */
  asTyped?: boolean;
  /** A carbon with no bonds and no label, from a ChemDraw file: drawn as nothing, as ChemDraw draws it (not CH4). */
  bare?: boolean;
  /**
   * A label from a ChemDraw file that gives no hydrogen count (no NumHydrogens): shown as written
   * (a bare "N"), its hydrogens worked out by the valence rule, as ChemDraw counts them (an amine
   * NH2 on a carbon). Means something only with fileLabel; a label typed here is read as written.
   */
  hByRule?: boolean;
  /** An NH or PH label added by Circle Rings or specified by typing. */
  ringH?: 'circle' | 'explicit';
  /** The charge is drawn by a separate circled-charge symbol, so the label leaves it out. */
  hideCharge?: boolean;
  /** Numbers after R groups are superscripts (R¹ rather than R₁); false keeps them down. Not set: R1, R12… go up, as the preferences say. */
  supDigits?: boolean;
  /** Characters of the label raised or lowered by hand, one mark per character ("^" up, "_" down, "=" on the line). */
  labelMarks?: string;
  /** The whole label is centred on the atom (ChemDraw's Center justification, as on Ru or Si), not its first letter. */
  centred?: boolean;
  /** The label stacked one piece per line above or below the atom (ChemDraw's LabelAlignment Above or Below), whatever the bonds. */
  stacked?: 'up' | 'down';
  /**
   * A ring-fusion carbon's H drawn as a mark on the atom (ChemDraw's H-Dot and H-Dash): a filled
   * dot for an H toward the viewer, a hashed one for an H away.
   */
  hDot?: 'dot' | 'dash';
  /** Tables, diagrams or both lie over its structure without holding it: it was there first (editor/loose.ts). */
  loose?: 'table' | 'diagram' | 'both';
  /** A stacked label with ChemDraw's LineHeight auto: its lines 1.15 of the size apart, not the tighter usual. */
  stackedLoose?: boolean;
  /** The file's node said which way the label runs (ChemDraw's LabelDisplay), so a save says so too. */
  fixedDir?: boolean;
  /** Show this atom's R/S label when it has one (ChemDraw's "Show Stereochemistry"). */
  showStereo?: boolean;
  /** Where the stereo label sits (relative to the atom), and its text as saved or typed by hand. */
  stereoLabel?: StereoLabel;
  /** The person chose to ignore this atom's chemistry warnings (ChemDraw's IgnoreWarnings). */
  ignoreWarnings?: boolean;
  /** Which of its warnings are ignored, where Chemweave was told which (warnings/control.ts); ignoreWarnings then only says so to other programs. */
  ignored?: Record<string, string>;
  /** A highlight drawn behind the atom (a disc of this colour), to pick out part of a structure. */
  highlight?: string;
  /** How the highlight is drawn (its shape, size, shadow…); the usual look when not set. */
  hl?: HighlightStyle;
  /** Unpaired electrons: a doublet radical uses one bond's worth of valence, a carbene two. */
  radical?: 'singlet' | 'doublet' | 'triplet';
  /**
   * A point of attachment, where this structure joins something not drawn: no atom, just the
   * end of the bond, marked with a wavy line ('Wavy', ChemDraw's ExternalConnectionType).
   */
  attach?: string;
  /** The number in a numbered point of attachment, drawn in a black diamond (ExternalConnectionNum). */
  attachNum?: number;
  /** The atom's number (ChemDraw's AtomNumber), kept as the text the file has. */
  atomNumber?: string;
  /** Show the atom number beside the atom (the ' key; ChemDraw's ShowAtomNumber). */
  showNumber?: boolean;
  /** Where the shown number sits, relative to the atom, when the file says or it was moved. */
  numberLabel?: {
    dx: number; dy: number; size: number;
    /** The number's own colour and ChemDraw face bits (1 bold, 2 italic), when the file gives it one (a bold blue 4). */
    color?: string; face?: number;
  };
  /**
   * The atom-atom map number across a reaction (Chemistry ▸ Reactions and Schemes ▸ Map Atoms, or a
   * mapped reaction SMILES or RXN file): an atom in a product has the number of the starting-material
   * atom it came from. Written to molfiles (V2000 mmm) and reaction SMILES ([CH3:4]) when asked.
   */
  mapNo?: number;
  /**
   * The atom's own number while it has a map number, so that Clear Atom Map gives it back: the hidden number that Map Atoms
   * wrote its own over, or `true` where the number in place is the atom's own and only happens to be the map number too.
   */
  ownNumber?: string | true;
  /**
   * Part of its structure's focal point (chem/focal.ts): the spot that lines up with other
   * structures' when aligning. One marked atom, a bond's two, or a ring's atoms.
   */
  focal?: boolean;
  /**
   * Enhanced stereo (ChemDraw's EnhancedStereoType): this stereocentre's configuration is known
   * as drawn ('abs'), or belongs to a group whose centres are a mixture of both forms ('and',
   * labelled &1) or are one form that isn't known ('or', labelled or1).
   */
  enhStereo?: EnhancedStereo;
  /**
   * A multicentre point (ChemDraw's MultiAttachment node): not an atom but the middle of these
   * atoms together, the ring or π-bond a metal is bonded to all at once (η⁵-C₅H₅, η²-alkene,
   * η³-allyl, an agostic C–H). A bond to it is a hapto bond, ηⁿ with n the number of atoms. It
   * sits at their centre, follows them when they move, and goes when fewer than two are left.
   */
  multi?: number[];
  /**
   * On a multicentre point: its π-system drawn with its double bonds (Kekulé form) rather than
   * delocalized (a circle in an η⁵/η⁶ ring, an arc over an η³-allyl), which is how it is drawn
   * when bonded to a metal. Only the look: the bonds are the same either way.
   */
  kekule?: boolean;
  /**
   * On a multicentre point: a variable attachment (ChemDraw's VariableAttachment node) rather
   * than a hapto bond's middle. The bond to it says the group is on one of `multi`'s atoms, which
   * one not known or not mattering. It sits at the middle of `ringOf` (the whole ring) when set.
   */
  variable?: boolean;
  /** A variable attachment's ring: the atoms whose middle it sits at (all of `multi` when not set). */
  ringOf?: number[];
  /**
   * On a metal: its electron count's values set by hand in the Side Panel (Electron Count), each
   * in place of the automatic one (chem/electrons.ts). Not set: everything automatic.
   */
  ecount?: ElectronCountSettings;
  /**
   * In a drawn resonance hybrid: this atom's charge and unpaired electron are shown for the whole ion, not on the atom
   * ('charge': only the charge, nitrogen dioxide's unpaired electron being on its nitrogen in each structure).
   * See chem/hybrid.ts. Goes when either is changed.
   */
  hybrid?: true | 'charge';
  /**
   * The pairing chosen by hand for a step across an equivalency sign into this structure (Animate
   * Reaction, a '(turn)' step): the sign is only lines, so it is kept on one atom of the structure
   * after it. In atom ids, as on an arrow (Arrow.morph).
   */
  turnMorph?: MorphStep;
}

/** A metal's electron count as set by hand (Atom.ecount); each value left out is automatic. */
export interface ElectronCountSettings {
  /**
   * A ligand's type (L, X, LX, L2X, Z…, as letters and digits), by the ligand's name in the count
   * and the type worked out for it, joined by "|" (PPh3|L, Cl|X, η⁵-C₅ ring|L2X): chem/ecount-settings.ts
   * typeKey. Keys that match no ligand are not used.
   */
  types?: Record<string, string>;
  /** The metal's oxidation state (a whole number, −4 to +9, no more than the metal's valence electrons). */
  ox?: number;
  /** The complex's overall charge (otherwise the sum of the charges drawn on it; a whole number, −8 to +8). */
  charge?: number;
  /** The electron count expected for it (otherwise 18, or 16 for a square-planar d⁸ metal; 2 to 30). */
  expect?: number;
}

/** A metal atom: a metal element, or a label written for one (Pd, PdCl2, LnPd, [M]). */
export function isMetalAtom(a: Atom | undefined): boolean {
  if (!a || a.multi || a.attach) return false;
  if (!a.label) return isMetal(a.z);
  // (a contracted group or an abbreviation is a metal when the atom it is bonded by is one, whatever its name: an AlCl3
  // contracted on an ether; those that only start like a metal are groups: MOM, Allyl, Ind)
  if (a.group || NICKNAMES[a.label]) { const head = atomLabelGraph(a, 1)?.atoms[0]; if (head && !head.dummy && isMetal(head.z)) return true; }
  return !NICKNAMES[a.label] && (!!nickelBeside(a) || metalLabel(a.label));
}

/**
 * Whether a ring atom's label graph is a ring carbon that can take one of the ring's double bonds:
 * an uncharged carbon first, with single bonds in the label and room for one more bond after
 * counting its drawn bonds, the label's own bonds, and its written hydrogens.
 */
function ringCarbonLabel(g: MiniGraph | null, drawn: number): boolean {
  const head = g?.atoms[0];
  if (!g || !head || head.dummy || head.z !== 6 || head.charge) return false;
  const own = g.bonds.filter((b) => b.a === 0 || b.b === 0);
  return !own.some((b) => b.order !== 1) && drawn + own.length + (head.hCount ?? 0) < 4;
}

/**
 * The charge on a ring's carbon itself, plain or labeled: its own, one typed in its label (CH−, CMe−),
 * or one given to the whole label that no other atom of it takes: C, CMe or CNH2 with a −, whose
 * hydrogens are written, not CCO2 with one, whose carboxylate takes it (negativeChargeSite). 0 for
 * any atom but carbon, for a contracted group, and for a carbon with no p orbital free for the ring
 * (CH2, CMe2).
 */
export function ringCarbonCharge(a: Atom): number {
  if (a.z !== 6) return 0;
  if (!a.label) return a.charge;
  let g = a.group ? null : atomLabelGraph(a, 3);
  // (a − typed after a full group, CCH3−, is the ring's only where the carbon has room for it: read as on two single bonds)
  if (g && !g.atoms[0]?.charge && labelCharge(a.label) < 0) g = atomLabelGraph(a, 2) ?? g;
  const head = g?.atoms[0];
  if (!g || !head || head.dummy || head.z !== 6) return 0;
  if (g.bonds.reduce((n, b) => n + (b.a === 0 || b.b === 0 ? b.order : 0), head.hCount ?? 0) > 1) return 0;
  if (!a.charge || labelCharge(a.label)) return head.charge;
  // (its ring bonds, one of them double: the writer's count)
  const used = g.atoms.map((_, i) => (i ? 0 : 3));
  for (const b of g.bonds) { used[b.a] += b.order; used[b.b] += b.order; }
  // (an atom with all its hydrogens written, the NH2 of CNH2, takes no charge; the NH of CNH does)
  const open = (i: number) => implicitHydrogens(g.atoms[i].z, Math.ceil(used[i] - 1e-6), 0) > (g.atoms[i].hCount ?? 0);
  return head.charge + (negativeChargeSite(g.atoms, used, 0, a.charge, open, g.bonds) === 0 ? a.charge : 0);
}

/**
 * Whether the charge given to a labeled atom is its ring carbon's, a cyclopentadienide's, however the
 * ring is drawn (a circle or double bonds), for the molfile writer, a group's SMILES and Expand Label.
 */
export function labelChargeOnRing(doc: Doc, a: Atom): boolean {
  return !!a.label && a.charge < 0 && doc.inOddAromaticRing(a.id) && ringCarbonCharge(a) === a.charge;
}

/**
 * Which ring N (or P) atoms drawn between two aromatic (1½) bonds carry an H, for the aromatic
 * ring system holding `start` (its atoms joined by counted 1½ bonds between non-metals): true for
 * each such N with one (pyrrole's, indole's N1), false for one without (pyridine's, imidazole's
 * N3), from the system's Kekulé structure (systemKekule, which also says how tautomers are
 * settled). A system with no Kekulé structure gives none an H, as before.
 */
function ringNH(doc: Doc, start: number): Map<number, boolean> {
  const atoms = [start];
  const seen = new Set(atoms);
  const todo = new Set<number>();
  for (let k = 0; k < atoms.length; k++) for (const bid of doc.adj.get(atoms[k]) ?? []) {
    if (!aromaticBondInRing(doc, bid)) continue;
    todo.add(bid);
    const b = doc.bonds.get(bid)!;
    const o = b.a1 === atoms[k] ? b.a2 : b.a1;
    if (!seen.has(o)) { seen.add(o); atoms.push(o); }
  }
  const sys = systemKekule(doc, todo, atoms);
  const out = new Map<number, boolean>();
  for (const id of atoms) out.set(id, !!sys?.nh.has(id));
  return out;
}

/**
 * Does a label stand for a metal? A label read as a group is one when the atom it is bonded by is
 * a metal (PdCl2, SnBu3, Ti(OiPr)3), or when the metal written first is in it (L2PdCl2, Cs2CO3,
 * LiNMe2); not when its text only starts like one: PtBu2 is a P with two tert-butyls, NiPr2 an N
 * with two isopropyls, MOMO a MOM ether's O. A label that can't be read so, or stands for any atom
 * (M, MLn, [M], LnPd's L), goes by its first element written (isMetalLabel).
 */
function metalLabel(label: string): boolean {
  // a symbol that also names a group (Am, Pm, Bk, No) is the group; NiPr2 and PtBu2 are N and P
  if (GROUP_LIKE.has(label.trim()) || startsAsGroup(label)) return false;
  const g = labelGraph(label, 1), head = g?.atoms[0];
  if (!g || !head || head.dummy || head.z <= 0) return isMetalLabel(label);
  if (isMetal(head.z)) return true;
  // the metal written first, read into the group though bonded by another atom: L2PdCl2, Cs2CO3, LiNMe2
  const lead = leadingMetal(label);
  return lead !== null && g.atoms.some((a) => a.z === lead);
}

/** A multicentre point standing for several atoms at once (see Atom.multi), rather than an atom. */
export function isCentre(a: Atom | undefined): boolean {
  return !!a?.multi;
}

export interface EnhancedStereo {
  type: 'abs' | 'and' | 'or';
  /** Group number for 'and' and 'or' (1, 2…). */
  group?: number;
}

/**
 * The enhanced stereo group numbers a drawing's atoms (their `incoming` groups) take when merged or pasted:
 * a number the existing atoms already have for an AND or OR group goes to the next one free, so a group of the
 * drawing merged in never joins a group already there: centres with the same AND or OR number are
 * one group, whatever structure they are in (CTfile Formats, BIOVIA 2020, the V3000 collection
 * block's MDLV30/STERACn and MDLV30/STERELn), and two structures' &1 are two mixtures, not one.
 */
export function enhancedGroupsFor(existing: Doc | Iterable<Atom>, incoming: readonly (EnhancedStereo | undefined)[]): (type: 'and' | 'or', group: number) => number {
  const used = usedStereoGroups(existing);
  if (!used.and.size && !used.or.size) return (_t, g) => g;
  return enhancedGroupsFrom(used, incoming);
}

/** The enhanced stereo groups of some atoms, each with its atoms: abs, and each AND or OR group, told apart by its number. */
export function enhancedCenters<T extends Pick<Atom, 'enhStereo'>>(atoms: Iterable<T>): { type: EnhancedStereo['type']; atoms: T[] }[] {
  const out = new Map<string, { type: EnhancedStereo['type']; atoms: T[] }>();
  for (const a of atoms) {
    // (one with no type, as a damaged file can have, is in no group)
    if (!a.enhStereo?.type) continue;
    const { type, group } = a.enhStereo, key = type === 'abs' ? type : `${type} ${group ?? 1}`, g = out.get(key);
    if (g) g.atoms.push(a); else out.set(key, { type, atoms: [a] });
  }
  return [...out.values()];
}

/** The AND and OR group numbers a drawing's atoms use (kept up to date by enhancedGroupsFrom as structures are added). */
export interface UsedStereoGroups { and: Set<number>; or: Set<number> }

/** The AND and OR group numbers these atoms use, read once. */
export function usedStereoGroups(existing: Doc | Iterable<Atom>): UsedStereoGroups {
  const used: UsedStereoGroups = { and: new Set<number>(), or: new Set<number>() };
  for (const a of existing instanceof Doc ? existing.atoms.values() : existing) if (a.enhStereo?.type === 'and' || a.enhStereo?.type === 'or') used[a.enhStereo.type].add(a.enhStereo.group ?? 1);
  return used;
}

/**
 * enhancedGroupsFor against numbers already known to be used (`used`), which is updated with each
 * number handed out: adding many structures one after another, each looks at that running set
 * instead of going through every atom drawn so far.
 */
export function enhancedGroupsFrom(used: UsedStereoGroups, incoming: readonly (EnhancedStereo | undefined)[]): (type: 'and' | 'or', group: number) => number {
  // (the numbers in use before this structure: the ones it hands out are added to `used` for the next one)
  const before = { and: new Set(used.and), or: new Set(used.or) };
  const map = { and: new Map<number, number>(), or: new Map<number, number>() };
  // (the drawing's own numbers are taken too, so two of its groups never become one)
  const taken = { and: new Set(before.and), or: new Set(before.or) };
  for (const e of incoming) if (e?.type === 'and' || e?.type === 'or') taken[e.type].add(e.group ?? 1);
  return (type, group) => {
    const m = map[type];
    if (!m.has(group)) {
      let n = group;
      if (before[type].has(group)) for (n = 1; taken[type].has(n); n++);
      taken[type].add(n);
      used[type].add(n);
      m.set(group, n);
    }
    return m.get(group)!;
  };
}

/** On copies of bonds (`ids`: each bond of `from` to its copy), the bonds a file said each one crosses are their own copies. */
export function copyCrossing(doc: Doc, from: Iterable<Bond>, ids: ReadonlyMap<number, number>): void {
  for (const b of from) {
    const to = ids.get(b.id);
    if (to === undefined || !b.crossing) continue;
    const crossing = b.crossing.map((x) => ids.get(x)).filter((x): x is number => x !== undefined);
    doc.updateBond(to, { crossing: crossing.length ? crossing : undefined });
  }
}

/** An enhanced stereo label as drawn: abs, &1, or1. */
export function enhancedText(e: EnhancedStereo): string {
  return e.type === 'abs' ? 'abs' : e.type === 'and' ? `&${e.group ?? 1}` : `or${e.group ?? 1}`;
}

/** The chiral flags a structure can carry (ChemDraw's symbols, drawn as a boxed word). */
export const CHIRAL_FLAGS: Record<string, string> = { Absolute: 'Abs', Relative: 'Rel', Racemic: 'Rac' };

/** Size of a chiral flag's word, from its box (ChemDraw's box is 2 pt clear of the text all round). */
export function flagTextSize(s: { y1: number; y2: number }): number {
  return Math.max(3, (Math.abs(s.y2 - s.y1) - 4) / 1.15);
}

/** Valence an atom's radical takes up (no hydrogens fill it). */
export function radicalElectrons(a: Atom): number {
  return a.radical === 'doublet' ? 1 : a.radical ? 2 : 0;
}

export interface StereoLabel {
  /** The text saved with the drawing; shown only while the live label isn't known, or when typed by hand. */
  text: string;
  /** Start of the text's baseline, relative to the atom (or to the middle of the bond). */
  dx: number;
  dy: number;
  size: number;
  italic?: boolean;
  /** Typed by hand: always shows `text` instead of the worked-out label. */
  manual?: boolean;
  /** Placed by ChemDraw as an offset from its atom or bond (PositioningType offset), which a save has to say or ChemDraw moves it. */
  offset?: boolean;
  /** From ChemDraw's file: `text` stands until the structure changes, with a warning where the rules work out otherwise. */
  fromFile?: boolean;
  /** Placed and sized by Chemweave when it was saved, not by a person or another program: it keeps its place while Settings gives the size it was saved at, and is placed anew at another. */
  auto?: boolean;
  /** A typed label's text before it was typed (a file's, or one saved with the drawing): it comes back when the typed text is cleared. */
  typedOver?: { text: string; fromFile?: boolean };
}

/** R/S and E/Z labels worked out for a drawing: a descriptor, null for none, undefined while not known. */
export interface StereoInfo {
  atom(id: number): string | null | undefined;
  bond(id: number): string | null | undefined;
  /**
   * True when the rules can't decide an atom's or bond's label because an undefined group (R, Ar,
   * a label that can't be read) sets the order of its neighbours.
   */
  undecided?(kind: 'a' | 'b', id: number): boolean;
  /** True while what the rules work out is what they first worked out for it: its structure hasn't changed since. */
  asFirst?(kind: 'a' | 'b', id: number): boolean;
  /** What the rules first worked out for a label from ChemDraw's file that has been asked about (asFirst); undefined when nothing was. */
  firstOf?(kind: 'a' | 'b', id: number): string | null | undefined;
  /**
   * True while nothing has been worked out for it since its structure changed, or the engine failed
   * on it: what it shows is what it showed before, which may now be wrong. A file made of the
   * drawing leaves such a label out rather than write one that says the wrong thing.
   */
  stale?(kind: 'a' | 'b', id: number): boolean;
  /** For an R or S at an atom that gives its lone pair to a metal or boron: that atom, whether it is one of the groups the label is read by, and the free ligand's label (null: none; undefined: not known). */
  countsMetal?(id: number): { metal: number; counted: boolean; free: string | null | undefined } | undefined;
  /** All the atoms `stale` is true of, asked once for a file rather than atom by atom. */
  staleAtoms?(): ReadonlySet<number>;
  /** The drawing is going to be swapped for another: gives back what was first read of it, which is of the other no longer. */
  forgetFirst?(): ReadonlyMap<string, string | null>;
  /** Changes whenever a label does. */
  readonly version?: number;
  /** False while labels shown are still being worked out (chem/off-screen-stereo.ts). */
  readonly settled?: boolean;
  /** True when some could not be worked out, so a file made of the drawing leaves those out (WriteOptions.staleStereoOut); not while they are only waited for. */
  readonly gaveUp?: boolean;
  /** Atoms of structures the engine can't read (a carbon with five bonds): the labels they are to show are left out (stereoLeftOut). */
  readonly unreadable?: ReadonlySet<number>;
}

/**
 * The labels `info` has now for the given atoms and bonds, kept apart from it: a copy of part of a
 * drawing shows them as the drawing did, and does not change with the drawing (whose labels are
 * live, and are swapped for another tab's when one comes to the front). Null for null, and while
 * the labels are still being worked out: the copy then has its own worked out. Not with `passing`,
 * for a copy drawn at once and let go (a moving part, a frame of a turn): it is given what is known
 * and never asks the engine itself, and whoever draws it does so again once more is known.
 */
export function frozenStereo(info: StereoInfo | null, atoms: Iterable<number>, bonds: Iterable<number>, passing = false): StereoInfo | null {
  if (!info) return null;
  // (nothing asked of the engine for it: nothing to keep)
  if (!passing && (info.settled === false || (info.settled && !info.version))) return null;
  type Kept = { label: string | null | undefined; undecided?: boolean; asFirst?: boolean; stale?: boolean };
  const keep = (kind: 'a' | 'b', id: number): Kept => ({
    label: kind === 'a' ? info.atom(id) : info.bond(id),
    ...(info.undecided ? { undecided: info.undecided(kind, id) } : {}),
    ...(info.asFirst ? { asFirst: info.asFirst(kind, id) } : {}),
    ...(info.stale ? { stale: info.stale(kind, id) } : {}),
  });
  const a = new Map<number, Kept>(), b = new Map<number, Kept>();
  for (const id of atoms) a.set(id, keep('a', id));
  for (const id of bonds) b.set(id, keep('b', id));
  const of = (kind: 'a' | 'b', id: number) => (kind === 'a' ? a : b).get(id);
  return {
    atom: (id) => a.get(id)?.label,
    bond: (id) => b.get(id)?.label,
    ...(info.undecided ? { undecided: (kind: 'a' | 'b', id: number) => !!of(kind, id)?.undecided } : {}),
    ...(info.asFirst ? { asFirst: (kind: 'a' | 'b', id: number) => !!of(kind, id)?.asFirst } : {}),
    ...(info.stale ? { stale: (kind: 'a' | 'b', id: number) => !!of(kind, id)?.stale } : {}),
    version: info.version ?? 0,
    ...(info.unreadable?.size ? { unreadable: new Set([...a.keys()].filter((id) => info.unreadable!.has(id))) } : {}),
  };
}

/** Whether a bond of this order can have its second (or third) line drawn this way: a double bond any way, a triple bond dashed. */
export const line2Fits = (order: number, line2: Bond['line2']): boolean => !line2 || order === 2 || (order === 3 && line2 === 'dash');

/**
 * Give `out`, a copy of part of a drawing with the same ids, the labels of the drawing as they are now.
 * Where they are still being worked out the copy has its own worked out (frozenStereo), and is told what the
 * rules first said of the labels from ChemDraw's file: one whose structure was edited since is not the file's any more.
 */
export function carryStereo(out: Doc, info: StereoInfo | null): void {
  out.stereo = frozenStereo(info, out.atoms.keys(), out.bonds.keys());
  if (out.ownsStereo || !info?.firstOf) return;
  const first = firstLabelsIn(out, info);
  if (first) out.firstLabels = first;
}

/**
 * The key of what was first read of a label (Doc.firstLabels): the atom or bond, and the file's text for it, which a mirroring
 * turns into the mirror image's ((Sa) becomes (Ra)): what the rules said of the one says nothing of the other.
 */
export function firstKey(kind: 'a' | 'b', id: number, x: { stereoLabel?: StereoLabel } | undefined): string {
  const l = x?.stereoLabel;
  return l?.fromFile && l.text !== undefined ? `${kind}${id}:${l.text}` : kind + id;
}

/** What the rules first said of a drawing's labels from ChemDraw's file (Doc.firstLabels), as `info` has them; null when nothing. */
function firstLabelsIn(out: Doc, info: StereoInfo): Map<string, string | null> | null {
  const first = new Map<string, string | null>();
  const add = (kind: 'a' | 'b', x: { id: number; stereoLabel?: StereoLabel }) => {
    if (!x.stereoLabel?.fromFile || x.stereoLabel.manual) return;
    const l = info.firstOf!(kind, x.id);
    if (l !== undefined) first.set(firstKey(kind, x.id, x), l);
  };
  for (const a of out.atoms.values()) add('a', a);
  for (const b of out.bonds.values()) add('b', b);
  return first.size ? first : null;
}

export interface Bond {
  id: number;
  a1: number;
  a2: number;
  /** 1, 1.5 (aromatic), 2, 3 or 4. */
  order: number;
  /**
   * A ChemDraw order this program has no bond for (2.5, 3.5, 4.5, 5, 5.5 or 6), read from a file:
   * the bond is drawn as `order`, the nearest it has (fileOrderShown), and written back with the
   * file's order while that is unchanged.
   */
  fileOrder?: string;
  display: BondDisplay;
  dpos: DoublePos;
  color?: string;
  /** Line widths relative to the document style. */
  s?: number;
  /**
   * A structure's own drawing settings, in points, where they aren't the document's scaled by `s`
   * (ChemDraw keeps these on each bond of a structure drawn at other settings): the width of a bold
   * bond (a wedge's wide end is 1.5 times it), the distance between a hashed bond's hashes, the gap
   * kept round labels and at crossings, and the bond length new bonds on the structure get.
   * Read with bondWidths (style.ts).
   */
  boldWidth?: number;
  hashSpacing?: number;
  marginWidth?: number;
  bondLength?: number;
  /**
   * The gap between a double bond's lines as a percentage of its bond length, where it isn't the
   * document's (ChemDraw's BondSpacing): kept when a drawing takes a new style for new work only.
   */
  bondSpacing?: number;
  /** An aromatic bond (order 1.5) in a ring drawn with a circle rather than a dashed second line. */
  circle?: boolean;
  /** An aromatic bond (order 1.5) drawn as one line, as ChemDraw draws its Order="1.5" with no second line (its dashed aromatic bond is Order 2 with Display2 Dash). */
  plain?: boolean;
  /** Where it sits among bonds that cross it (higher in front; else the order it was drawn in). ChemDraw's Z. */
  z?: number;
  /**
   * Bonds a file says this one crosses (ChemDraw's CrossingBonds, which counts near misses too: a
   * bond passing just beyond another's end). Used only while they still pass close.
   */
  crossing?: number[];
  /**
   * How a double bond's second line is drawn, where it isn't a plain line (ChemDraw's Display2):
   * dashed (a partial double bond, as in an amide's resonance form), bold or hashed. A triple bond's third
   * line may be dashed too (a bond between double and triple, as in an azide's resonance hybrid).
   */
  line2?: 'dash' | 'bold' | 'hash';
  /** Which character of a1's label the bond meets, counted from 0 (ChemDraw's BeginAttach; unset is the default). */
  beginAttach?: number;
  /** Which character of a2's label the bond meets, counted from 0 (ChemDraw's EndAttach; unset is the default). */
  endAttach?: number;
  /**
   * Which end of a1's label the bond is at, as the label is typed, for a label between two bonds: "L:CONH" its left end, the C=O, "R:CONH" its right, the N.
   * Said once, as the label is given its bonds (keepLabelEnds), so that moving, joining or copying can't put the bond at the other end: read from the page,
   * the bond on the left is at the left end. It holds for the label it names only. The label is shown so that the page says the same, and a file says it beside where the page can't (ENDS_TAG).
   */
  beginEnd?: string;
  /** The same for a2's label. */
  endEnd?: string;
  /** The person chose to ignore this bond's chemistry warnings. */
  ignoreWarnings?: boolean;
  /** Which of its warnings are ignored (as an atom's `ignored`). */
  ignored?: Record<string, string>;
  /**
   * In a drawn resonance hybrid: the order its lines are drawn with (1.5 with a dashed second line, 2, or 3 with a
   * dashed third line), where `order` is the best resonance structure's (chem/hybrid.ts). Goes when the bond is given an order.
   */
  hybrid?: 1.5 | 2 | 3;
  /**
   * Drawn without the line of the π bond that the orbital on it shows: a double bond as a single one, a triple
   * one as a double one. The bond itself is what it was. Kept in step with the orbitals (chem/orbital-follow.ts).
   */
  sigma?: boolean;
  /**
   * A hapto bond (to a multicentre point) drawn as a line from the metal to each of the point's
   * atoms, rather than one line to their middle.
   */
  spokes?: boolean;
  /**
   * A double bond to a group (a ring S=O's =O) that a chair or boat put axial or equatorial with no
   * face given: its place there says nothing about the centre, so it is not read as a
   * configuration (as a wavy bond would say, which a double bond can't be). On a double bond it
   * is never cleared (changing the bond's order or color keeps it): the centre's configuration is
   * given by a wedge on one of its ring bonds. Also a single bond to a group that starts with a
   * double bond (a vinyl, acyl or carboxyl group) that the chair or boat placed with no face
   * given, where a wavy bond would also say the group's E or Z is not known. There it means only
   * "this group's face was never given", and goes once a face is given: a wedge drawn on the bond
   * (a wedge, hashed or hollow wedge; another look, plain bold say, keeps it), or the ring redrawn
   * (layoutRing) with a face read for the group from elsewhere (a wedge on a ring bond at its
   * centre), or drawn flat, where the next chair notes it again if no face is given by then.
   * Also a single bond that holds the wedge of its group's own first atom; there a wedge drawn from the ring is read while
   * it is there, and the note stays.
   */
  faceGuessed?: boolean;
  /**
   * A wavy bond a chair or boat drew for a group whose face was not given: drawn flat again, it is
   * a plain bond again (a wavy bond drawn by hand stays wavy). Kept on the bond, so undo, copy, a
   * save and a recolor keep it; dropped whenever the bond's look is set (wavy again by hand too)
   * or its order changes.
   */
  shapeWavy?: boolean;
  /** Show this double bond's E/Z label when it has one. */
  showStereo?: boolean;
  /** Where the E/Z label sits, relative to the middle of the bond. */
  stereoLabel?: StereoLabel;
  /** A highlight drawn behind the bond (a broad band of this colour), to pick out part of a structure. */
  highlight?: string;
  hl?: HighlightStyle;
}

export interface TextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  sub?: boolean;
  sup?: boolean;
  /** Formula style: digits become subscripts, charges superscripts. */
  formula?: boolean;
  size?: number;
  font?: string;
  color?: string;
  /** A coloured background behind the text, like a highlighter pen (documents). */
  highlight?: string;
  /** A document's figure, table or field sitting in the text: its one character (U+FFFC) stands for the object with this id. */
  obj?: number;
  /** A line through the text (shown on deleted text while changes are tracked). */
  strike?: boolean;
  /** Documents with tracked changes: this text was inserted or deleted, by whom and when ("ins|Robin|2026-10-14T21:00:00Z"; see document/revisions). */
  rev?: string;
  /** Documents with tracked changes: this text's formatting was changed, by whom and when, and how it looked before ("Robin|2026-10-14T21:00:00Z|{\"bold\":true}"; see document/revisions). */
  fmt?: string;
  /** Not shown: laid out with no width (tracked changes hidden by a markup view). Only ever on runs being laid out, never in a file. */
  hide?: boolean;
  /** Documents: the comments this text is under, by id, joined by commas ("2,5"; see document/comments). */
  cmt?: string;
  /** Where the text links to: a web page, a DOI, an e-mail address, a file or a place in the file (see links.ts). */
  link?: string;
  /** Character spacing: points added after each character (less than 0 is condensed), as PowerPoint's Character Spacing. */
  spacing?: number;
  /** Slides: a PowerPoint field (slidenum, datetime1…) that PowerPoint fills in; this is the text it last showed. */
  field?: string;
  /** Slides: a citation of one of the presentation's references (by id), its text the reference's number on the slide (Insert ▸ Citation). */
  cite?: string;
  /**
   * The text's language (a tag such as de-DE), for spelling, when not US English: kept from
   * PowerPoint, and from Word (w:lang) where not the document's own language (DocText.lang).
   */
  lang?: string;
  /** Small capitals: lower-case letters shown as smaller capitals (documents). */
  smallCaps?: boolean;
  /** All capitals: letters shown as capitals, the text itself unchanged (documents). */
  allCaps?: boolean;
  /** Documents: the character style the text is in (Emphasis, Strong…), by id; its look is in the run itself. */
  cstyle?: string;
  /** Documents: the content control (another program's, such as Chem4Word's) this text sits in, by id (see DocText.controls). */
  cc?: string;
  /** Text effects (the Font box): no kerning between letter pairs (they are kerned unless this is set). */
  noKern?: boolean;
  /**
   * Documents: Word's kerning size (w:kern, in points) where the file's is not the usual 1 pt: text
   * this size and larger is kerned. Written back while it agrees with `noKern` at the text's size.
   */
  kernAt?: number;
  /** Text effects: no fill inside the letters (outline-only text, with `outline`). */
  noFill?: boolean;
  /** Text effects: how much shows through the letters' fill, 0 (solid) to 1. */
  transparency?: number;
  /** Text effects: a line round each letter, in this colour, `outlineW` points wide (0.75 unless set). */
  outline?: string;
  outlineW?: number;
  /** Text effects: a soft drop shadow, down and to the right. */
  shadow?: boolean;
  /**
   * Documents: Word 2010's text effects as a Word file had them (its w14 elements: glow,
   * reflection, 3-D, and the exact shadow, outline and fill), written back as they were; the
   * shadow, outline and fill only while they still match the run's own above.
   */
  wfx?: string;
  /**
   * The underline's kind, by the name the file gave it, while `underline` is on: Word's (double,
   * wave, dotted, thick, words..., ECMA-376 part 1, 17.18.99) in documents, Excel's (double,
   * singleAccounting, doubleAccounting, 18.18.85) on sheets. Drawn as a single line where this
   * program has no drawing of its own for it. Absent: a single line.
   */
  ukind?: string;
  /**
   * Documents: Word's run properties this program doesn't model (emboss, imprint, a text border,
   * character scale, an emphasis mark, right to left...), as the file had them (JSON, by their
   * place in w:rPr: io/docx-read.ts KEPT_RPR), written back with the run.
   */
  wrx?: string;
  /** Documents: the underline's own colour (Word's w:u w:color), when not the text's. */
  ucolor?: string;
  /** Double strikethrough (Word's w:dstrike, 17.3.2.9), while `strike` is on. */
  dstrike?: boolean;
  /**
   * Slides: PowerPoint's run formatting this program doesn't model (a gradient fill, glow, a
   * double underline, a theme or East Asian font...), as the file had it (JSON, io/pptx-keep.ts),
   * written back while the looks it goes with are unchanged.
   */
  pfx?: string;
  /** Documents: not spell- or grammar-checked (Word's Do not check spelling or grammar: chemical names, citations). */
  noProof?: boolean;
  /** Documents: the text raised (less than 0: lowered) from the line by this many points, at its own size (Word's Font > Advanced > Position). */
  raise?: number;
  /**
   * Which font a ChemDraw file had the run's signs in: true for its Symbol font (•, ° stay in it,
   * though Arial has them), false for an ordinary font (a − stays in Arial, though Symbol has it).
   * Absent: signs only Symbol holds go in it, as ChemDraw writes them.
   */
  symbolFont?: boolean;
}

/** The text effects a run can have (the Font box), copied together onto every piece of it that is drawn. */
export type TextFx = Pick<TextRun, 'noKern' | 'noFill' | 'transparency' | 'outline' | 'outlineW' | 'shadow'>;


/**
 * Formatting a text takes where its runs don't set their own: the placeholders on slides take
 * the slide master's fonts, sizes and colours this way, so changing the master changes them.
 */
export type TextBase = Pick<TextRun, 'size' | 'font' | 'color' | 'bold' | 'italic'>;
const BASE_KEYS = ['size', 'font', 'color', 'bold', 'italic'] as const;

/** Runs with the base formatting filled in wherever a run doesn't set its own. */
/** A drawing's own caption font, as the base its captions' text takes (none when it is Arial, the plain default). */
export function captionBase(style: { captionFont: string }): TextBase | undefined {
  const f = style.captionFont?.trim();
  return f && !/^arial$/i.test(f) ? { font: f } : undefined;
}

/** How wide text is, for putting it in the middle or at the bottom of its box: the app gives its own fonts' widths (measureText); Arial's otherwise. */
let boxMeasure: Measure = (t, s, _f, st) => arialWidth(t, s, st.includes('bold'));
export const setBoxMeasure = (m: Measure): void => { boxMeasure = m; };

/** How far below its box's top a caption's first baseline goes (see InBox): the text laid out as slides lay it out, `base` its placeholder's look. */
export function inBoxDy(c: Omit<Caption, 'id'>, at: BoxText, base: TextBase | undefined, size: number): number {
  // (with no text, where its first line will be)
  const text = c.runs.some((r) => r.text) ? c.runs : [{ text: 'X' }];
  const lay = layoutText({ ...c, runs: applyBase(text, base), single: PPT_SINGLE }, base?.size ?? size, boxMeasure);
  const first = lay.lines[0] ? lay.lines[0].ascent / ASCENT : base?.size ?? size;
  const spare = (c.boxH ?? 0) - at.t - at.b - (lay.box.y2 - lay.box.y1);
  return at.t + (at.anchor === 'ctr' ? spare / 2 : at.anchor === 'b' ? spare : 0) + PPT_ASCENT * first;
}

/** What a change to a caption must hold for its text to be put in its box again. */
const IN_BOX_KEYS = ['runs', 'paras', 'wrap', 'boxH', 'fit', 'cols', 'colGap', 'lineHeight', 'lineSpacing', 'inBox'] as const;

/** A caption with its text put where it goes in its box (InBox), the box where it is. */
export function putInBox<C extends Omit<Caption, 'id'>>(c: C, base: TextBase | undefined, size: number): C {
  if (!c.inBox || c.boxH === undefined) return c;
  const dy = inBoxDy(c, c.inBox, base, size);
  const by = dy - c.inBox.dy;
  if (Math.abs(by) < 1e-6) return c;
  // (turned text: along the box's own side, as it turns about its start)
  const a = ((c.rot ?? 0) * Math.PI) / 180;
  return { ...c, x: c.x - by * Math.sin(a), y: c.y + by * Math.cos(a), inBox: { ...c.inBox, dy } };
}

/** A box's margins made bigger or smaller with it. */
export const scaleInBox = (b: InBox, k: number): InBox => ({ ...b, l: b.l * k, t: b.t * k, r: b.r * k, b: b.b * k, dy: b.dy * k });

export function applyBase(runs: TextRun[], base: TextBase | undefined): TextRun[] {
  if (!base) return runs;
  return runs.map((r) => {
    const out = { ...r };
    for (const k of BASE_KEYS) if (out[k] === undefined && base[k] !== undefined) (out as Record<string, unknown>)[k] = base[k];
    return out;
  });
}

/**
 * The reverse, for runs that were given the base to edit: formatting that only repeats the base
 * is left off, so the text keeps following it. Bold or italic in the base that a run no longer
 * has was switched off on purpose, and is kept off.
 */
export function stripBase(runs: TextRun[], base: TextBase | undefined): TextRun[] {
  if (!base) return runs;
  return runs.map((r) => {
    const out = { ...r } as Record<string, unknown>;
    for (const k of BASE_KEYS) {
      if (out[k] !== undefined && out[k] === base[k]) delete out[k];
      else if (out[k] === undefined && base[k] === true) out[k] = false;
    }
    return out as unknown as TextRun;
  });
}

/** The text boxes a slide layout provides, filled in from the slide master. */
export type Placeholder = 'title' | 'subtitle' | 'body';

/** How the lines of a text sit in its box ('justify': stretched to both edges, ChemDraw's "Full"). */
export type Justify = 'left' | 'center' | 'right' | 'justify';

/**
 * Formatting of one paragraph (the text between two line breaks). Everything is optional, so a
 * plain paragraph is {}.
 */
/** Where a frame of paragraphs floats (ParaStyle.frame). */
export interface ParaFramePlace { w: number; align: 'left' | 'center' | 'right'; wrap: 'square' | 'topBottom'; gap: number }

export interface ParaStyle {
  /** A bullet or numbered list item. */
  list?: 'bullet' | 'number';
  /** List level: 0 is the outermost, each level is indented one step further. */
  level?: number;
  /** Carries on the list item above (Shift+Enter): indented with it, with no bullet of its own. */
  cont?: boolean;
  /**
   * Documents: the next line of the paragraph above, after a line break (Shift+Enter; Word's text
   * wrapping break): no space between them and no first-line indent of its own, and saved to Word
   * in the same paragraph as that one.
   */
  soft?: boolean;
  /**
   * Documents: Word's paragraph properties this program doesn't model (a text frame or drop cap,
   * an outline level of its own, right to left, East Asian line breaking...), as the file had them
   * (JSON, by their place in w:pPr: io/docx-read.ts KEPT_PPR), written back with the paragraph.
   */
  wpx?: string;
  /** This paragraph's own alignment, in place of the text box's. */
  align?: Justify;
  /** Extra space above and below the paragraph, in points. */
  spaceBefore?: number;
  spaceAfter?: number;
  /** Extra left indent, in points. */
  indent?: number;
  /** Documents: the named style (Normal when left out), for Heading 1 and the rest. */
  style?: string;
  /**
   * Slides: PowerPoint's paragraph settings this program doesn't model (right to left, font
   * alignment, a bullet's colour and size, its margins as PowerPoint had them...), as the file had
   * them (JSON, io/pptx-keep.ts), written back while the paragraph's own settings are unchanged.
   */
  ppx?: string;
  /** Documents: starts a new page. */
  pageBreak?: boolean;
  /**
   * An SI project's Live Preview: pages this document leaves out (the Spectra section, shown on its
   * own) print just before this paragraph's page, or after the whole document (`after`). The pages
   * from here on are numbered past them, and the contents list their headings, `at` pages into them.
   */
  leftOut?: { pages: number; heads: { level: number; text: string; at: number }[]; after?: boolean };
  /** Documents set in columns: starts the next column. */
  colBreak?: boolean;
  /** Documents: the first line's indent from the rest, in points (less than 0 hangs it out). */
  firstLine?: number;
  /** Documents: line spacing as a multiple of single spacing (single when left out). */
  line?: number;
  /** Documents: kept on the same page as the paragraph after it (headings). */
  keepNext?: boolean;
  /** Documents: its lines kept together on one page (Word's Keep lines together). */
  keepLines?: boolean;
  /**
   * Documents: starts below any figure floating beside it, never next to one the text above
   * wraps round (Word's text wrapping break with Clear: All, just before the paragraph).
   */
  clear?: boolean;
  /**
   * Documents: in a frame floating at the left, center or right of the margins, `w` points wide,
   * with the text beside it (Square) or only above and below it (Top and Bottom), `gap` points
   * clear of it at the sides. The paragraphs after it with the same frame are in it too (Word's
   * text frame, w:framePr): a figure and its caption float together.
   */
  frame?: ParaFramePlace;
  /** Documents: a single first or last line may be left on a page by itself (Word's Widow/Orphan control off). */
  noWidow?: boolean;
  /**
   * Documents: a right-to-left paragraph (Hebrew, Arabic: Word's w:bidi). Its lines start at the
   * right; its alignment and indents are by start and end (left is the start: on the right).
   */
  rtl?: boolean;
  /** Documents: indent from the right margin, in points. */
  indentRight?: number;
  /** Documents: line spacing in points instead of a multiple: exactly this, or at least this. */
  linePt?: number;
  lineRule?: 'exact' | 'atLeast';
  /**
   * Documents: a new section starts with this paragraph (a section break before it), with how
   * it starts and its own page setup, header and footer, page numbering and line numbers.
   */
  section?: SectionBreak;
  /** Documents: this paragraph's lines get no line numbers (Word's Suppress Line Numbers). */
  noLineNumbers?: boolean;
  /** Don't hyphenate this paragraph (Word's Don't hyphenate, under Line and Page Breaks). */
  noHyphen?: boolean;
  /**
   * Documents: a list number's own bold or italic, where it differs from the paragraph style's
   * (from a Word file: its paragraph mark's or its list level's formatting). Numbers otherwise take
   * the paragraph style's bold and italic, as in Word.
   */
  numLook?: { bold?: boolean; italic?: boolean };
  /** Documents: bookmarks at this paragraph (Insert > Document > Bookmark), by name, for links to point at. */
  marks?: string[];
  /** Documents: tab stops, in points from the left margin, in order (Word's default every half inch past the last). */
  tabs?: TabStop[];
  /** Documents: a numbered list's multilevel scheme (1. a. i. when left out; see paragraphs.ts LIST_SCHEMES). */
  scheme?: string;
  /** A bulleted list item's own bullet (from the bullet library, or a slide's from PowerPoint), in place of its level's. */
  bullet?: string;
  /** Slides: a numbered item's numbering as PowerPoint's (its buAutoNum type, such as alphaUcParenR), in place of its level's. */
  numType?: string;
  /**
   * The number a numbered list starts at (PowerPoint's Start at, Word's Set Numbering Value), when
   * not 1. In a document it may also stand further on in a list, where Word's numbers start again
   * (Restart Numbering): an item whose startAt the item before it at its level doesn't share.
   */
  startAt?: number;
  /**
   * Documents: the numbering starts again at this item, at its startAt (1 when not given), even where
   * the item before it at its level has the same startAt (a list that follows another one directly,
   * or two items that both start at 5).
   */
  restart?: boolean;
  /**
   * Documents: lines round the paragraph (Home > Borders), as Word's paragraph borders. Paragraphs
   * one after another with the same borders share one box, with `between` drawn between them.
   */
  border?: ParaBorders;
  /** Documents: the paragraph's background colour (Home > Shading), behind its text and up to its borders. */
  shade?: string;
  /** Documents: index entries marked in this paragraph (References > Mark Entry; Word's XE fields). */
  xe?: IndexMark[];
  /** Documents: citations marked here for a table of authorities (References > Mark Citation; Word's TA fields). */
  ta?: AuthorityMark[];
  /** Documents: the content control round whole paragraphs that this one is in, by id (see DocText.controls). */
  cc?: string;
}

/**
 * An index entry (Word's XE field): the word or phrase listed, and the entry under it when it is a
 * subentry ("Aldol reaction: asymmetric"); its page number, in bold or italic if chosen, or
 * instead a cross-reference ("See Enolates") in place of the page.
 */
export interface IndexMark {
  main: string;
  sub?: string;
  see?: string;
  bold?: boolean;
  italic?: boolean;
}

/**
 * A citation in a table of authorities (Word's TA field): its short form, which every mention
 * of it shares, and, on the one marked first, its long form (as listed) and its category (1
 * Cases, 2 Statutes and so on: see index-toa.ts).
 */
export interface AuthorityMark {
  short: string;
  long?: string;
  cat?: number;
}

/** A paragraph's borders: any of its four sides, and a line between paragraphs that share a box. */
export type ParaBorders = Partial<Record<'top' | 'bottom' | 'left' | 'right' | 'between', BorderLine>>;

/** A tab stop: where text after a tab lines up, and how (Word's left, centre, right and decimal tabs), with dots or a line leading to it. */
export interface TabStop {
  pos: number;
  kind: 'left' | 'center' | 'right' | 'decimal';
  leader?: 'dot' | 'hyphen' | 'underscore';
}

export interface Caption {
  /** Auto-Animate Steps: things with the same piece number move as one piece in the slide show (and are one picture in PowerPoint). */
  piece?: number;
  /** Part of a ChemDraw object from PowerPoint: saved back to PowerPoint as that object, which opens in ChemDraw (OleMark). */
  ole?: OleMark;
  id: number;
  /** The group it belongs to (Format > Group); things with the same number move and select together. */
  grp?: number;
  /** Groups inside groups as ChemDraw keeps them (outermost first; grp is the first), for writing the nesting back. Set only when nested. */
  grpPath?: number[];
  /** Its group's name (Slides: PowerPoint's Selection Pane), the same on every member, where it was given one. */
  grpName?: string;
  /** Place in the drawing order set by Format > Order (higher is in front); not set keeps the usual layers (issue #406, editor/stacking.ts). */
  stack?: number;
  /** Left end of the first line's baseline (for centred/right text, of the line box). */
  x: number;
  y: number;
  runs: TextRun[];
  justify: Justify;
  /** Width of the text box when known (from a file); used for centring and right alignment. */
  width?: number;
  /** Fixed distance between lines, in points (ChemDraw's "Fixed" line spacing). */
  lineHeight?: number;
  /** Line spacing as a multiple of single spacing (1.5, 2…), when there's no fixed lineHeight. */
  lineSpacing?: number;
  /** ChemDraw's variable line spacing (its usual): lines as close as their ink lets them (layout.ts inkGap). */
  inkLines?: boolean;
  /** Lines wrap to fit this width, in points (a text box); without it they break only at line breaks. */
  wrap?: number;
  /** Paragraph formatting, one per paragraph in order; missing entries are plain paragraphs. */
  paras?: ParaStyle[];
  /** A slide's title or text placeholder: formatted from the slide master, and shown with a prompt while empty. */
  ph?: Placeholder;
  /** Height of a placeholder's box, in points (its top is the top of the first line). */
  boxH?: number;
  /** Slide Master view: a layout's References placeholder, shown with sample lines (where slides' reference lines go). */
  refsBox?: boolean;
  /** Tied to a structure: it keeps its place beside it when the structure moves or changes. */
  attach?: Attachment;
  /** Don't warn about this compound label (shared with a different structure on purpose). */
  ignoreWarnings?: boolean;
  /** Which of its warnings are ignored (as an atom's `ignored`). */
  ignored?: Record<string, string>;
  /** The Results line under the text below a reaction arrow (yield, ee, dr): its own place and look. */
  results?: boolean;
  /**
   * Read as chemistry (true) or as plain text (false), set by hand; left out, a text box whose
   * whole text is a formula, ion or abbreviation (BF4−, DMAP, CH2Cl2) is read as chemistry by
   * itself (chem/species.ts), except text above and below reaction arrows.
   */
  chem?: boolean;
  /** Turned this many degrees clockwise about (x, y), the start of its first line. */
  rot?: number;
  /** Its name in the Selection Pane (Slides), when given one. */
  name?: string;
  /** Hidden (Selection Pane): not drawn, printed or picked, but kept and saved. */
  hidden?: boolean;
  /** Columns in a text box (it needs a width, `wrap`), and the room between them in points. */
  cols?: number;
  colGap?: number;
  /**
   * AutoFit (slides): left out, the box grows with its text; 'shrink' makes the text smaller to
   * fit a box of height boxH; 'fixed' keeps the box at boxH and lets the text run past it.
   */
  fit?: 'shrink' | 'fixed';
  /** Text direction: the text runs down (rotated 90°) or up (270°). Its turn is in `rot`; this says it is the text's direction, for PowerPoint. */
  dir?: 'vert' | 'vert270';
  /**
   * Slides: this placeholder's text direction (`dir`) was given to it on its slide, by Text Direction
   * or by the file (a `vert` of its own, ECMA-376 21.1.2.1.1 bodyPr), and is not its layout's. It
   * keeps the direction through a change of layout or master, and through a layout with no such box.
   */
  ownDir?: boolean;
  /**
   * Slides: a PowerPoint text box's frame as the file had it (JSON, io/pptx-keep.ts): its size and
   * place, where its text sits in it (anchor, margins) and how it fits, written back (moved with the
   * text) while the box's width, height, fit, direction and turn are unchanged here.
   */
  pbox?: string;
  /** Slides: where the text sits in its box of height boxH, as PowerPoint puts it there; left out, the text starts at the box's top left corner. */
  inBox?: InBox;
}

/** A PowerPoint text box's margins, in points, and which way its text is lined up in it, up and down (Top when left out). */
export interface BoxText { l: number; t: number; r: number; b: number; anchor?: 'ctr' | 'b' }

/**
 * Text in a PowerPoint box: `x` and `wrap` of the caption are inside the left and right margins, and
 * its first baseline is `dy` below the box's top. Text in the middle or at the bottom of its box is
 * put there again whenever it, or its box, changes (Doc.updateCaption); the box stays where it is.
 */
export interface InBox extends BoxText { dy: number }

/**
 * The shape of a highlight: discs and round-ended bands (round), or straight bands with sharp
 * corners where bonds meet and a disc round each atom label (straight). Files from before
 * straight highlights may say diamond or square; they are read as straight.
 */
export type HighlightShape = 'round' | 'straight';

/** How the end of a straight highlight looks: round, square past the atom, or a point. */
export type HighlightEnds = 'round' | 'square' | 'pointed';

/** How a highlight is drawn. Anything left out takes the usual look (HIGHLIGHT_DEFAULTS). */
export interface HighlightStyle {
  shape?: HighlightShape;
  /** Straight highlights only: how a line of highlighted bonds ends. */
  ends?: HighlightEnds;
  /** Bigger or smaller than usual: 1 is the usual size. */
  size?: number;
  /** Grow round an atom's label (Me, OTBS) so the whole label sits on the highlight. */
  fit?: boolean;
  shadow?: boolean;
  /** Fade out at the edges instead of a sharp edge. */
  soft?: boolean;
  /** Round highlights only: one even band along the bonds, with no bulging disc at each atom. */
  smooth?: boolean;
  /**
   * Run the highlight midway between a double bond's two lines (and round a ring drawn with its
   * double bonds inside, midway between the ring and those inner lines) instead of on the bond.
   */
  centre?: boolean;
  /** Soft edges: how much of the band fades, 0 to 1 of the way in from its edge to its middle. */
  softAmount?: number;
  /** Soft edges: fade at the outer edge, along the middle (a hollow band), or both (half each). */
  softSide?: HighlightSoftSide;
  /** How see-through the fill and texture are, 0 (solid) to 1 (clear). */
  transparency?: number;
  /** One colour, a gradient across, a gradient out from the bonds to the edge, or none (outline or texture only). */
  fill?: HighlightFill;
  /** A gradient's second colour ('' for white). */
  colour2?: string;
  /** A gradient across: its direction in degrees, 0 left to right, 90 top to bottom. */
  gradAngle?: number;
  /** Lines or dots over the fill (or on their own with no fill). */
  pattern?: Pattern | 'none';
  /** The texture's colour ('' for a darker shade of the highlight) and spacing in points (0 for the usual). */
  patternColour?: string;
  patternSize?: number;
  /** A line round the highlight's outline. */
  line?: HighlightLine;
  /** The outline's colour ('' for a darker shade of the highlight) and width in points. */
  lineColour?: string;
  lineWidth?: number;
  /** The shadow's colour, how dark it is (0 to 1), which way it falls (degrees, 45 down and to the right). */
  shadowColour?: string;
  shadowOpacity?: number;
  shadowAngle?: number;
  /** How far the shadow falls and how blurred it is, as parts of a bond length (times the highlight's size). */
  shadowDistance?: number;
  shadowBlur?: number;
  /** A soft halo of colour round the outside, as PowerPoint's glow. */
  glow?: boolean;
  /** The glow's colour ('' for the highlight's own), how far it reaches (part of a bond length) and how see-through it is. */
  glowColour?: string;
  glowSize?: number;
  glowTransparency?: number;
}

export type HighlightSoftSide = 'outer' | 'inner' | 'both';
export type HighlightFill = 'solid' | 'linear' | 'edge' | 'none';
export type HighlightLine = 'none' | 'solid' | 'dashed' | 'dotted';

export const HIGHLIGHT_DEFAULTS: Required<HighlightStyle> = {
  shape: 'round', ends: 'round', size: 1, fit: true, shadow: false, soft: false, smooth: false, centre: false,
  softAmount: 0.5, softSide: 'outer', transparency: 0, fill: 'solid', colour2: '', gradAngle: 0,
  pattern: 'none', patternColour: '', patternSize: 0, line: 'none', lineColour: '', lineWidth: 0.75,
  shadowColour: '#000000', shadowOpacity: 0.22, shadowAngle: 45, shadowDistance: 0.07, shadowBlur: 0,
  glow: false, glowColour: '', glowSize: 0.15, glowTransparency: 0.4,
};

/** Which side of its structure an attached caption sits on. */
export type AttachSide = 'below' | 'above' | 'left' | 'right';

/** What an attached caption shows about its structure (Analysis > Attach descriptors). */
export type DescriptorKey = 'formula' | 'name' | 'exact' | 'mw' | 'mz' | 'ea' | 'hrms' | `calc:${string}`;

/**
 * A caption tied to a structure: an ID label, a caption, or its descriptors (formula, masses…),
 * which are worked out again when the structure changes.
 */
export interface Attachment {
  /** The structure's atoms (any one still there finds it). */
  atoms: number[];
  side: AttachSide;
  /** Space between the structure and the caption, in points. */
  gap: number;
  /** How far it sits off the middle of that side (across for below and above, down for left and right), in points. */
  shift: number;
  /** Above or below: its left or right edge lined up with the structure's (absent: middles lined up); shift is then from that edge. */
  align?: 'left' | 'right';
  role: 'label' | 'caption' | 'descriptors';
  /** An ID label put beyond the captions tied on its side (Number Compounds, under a yield already there), not nearest the structure. */
  outer?: true;
  /** For descriptors: what is shown, in order, and the ion for m/z and HRMS. */
  show?: DescriptorKey[];
  adduct?: string;
  /** For descriptors: the structure as it was when they were worked out (they are redone when it changes). */
  sig?: string;
  /** The formula is being shown until the requested descriptors are available again. */
  formulaFallback?: boolean;
  /** For descriptors: the text says why they could not be worked out, in place of numbers that are no longer the structure's. */
  problem?: boolean;
  /** For descriptors: keep the text as it is (typed over by hand) instead of working it out again. */
  keepText?: boolean;
}

export type ArrowHead = 'none' | 'full' | 'halfLeft' | 'halfRight';

export interface Arrow {
  /** Slides: its name in PowerPoint's Selection Pane, where it was given one (not PowerPoint's own "Straight Arrow Connector 3"). */
  name?: string;
  /** Hidden (Selection Pane): not drawn, printed or picked, but kept and saved (figureHeld lists it with a hidden figure's arrows). */
  hidden?: boolean;
  /** Auto-Animate Steps: things with the same piece number move as one piece in the slide show (and are one picture in PowerPoint). */
  piece?: number;
  /** Part of a ChemDraw object from PowerPoint: saved back to PowerPoint as that object, which opens in ChemDraw (OleMark). */
  ole?: OleMark;
  /**
   * A line with an arrowhead drawn in PowerPoint (read from a slide): saved back as a PowerPoint
   * line of its own, not into a structure's picture, while it is an arrow PowerPoint can draw.
   */
  ppt?: boolean;
  id: number;
  /** The group it belongs to (Format > Group); things with the same number move and select together. */
  grp?: number;
  /** Groups inside groups as ChemDraw keeps them (outermost first; grp is the first), for writing the nesting back. Set only when nested. */
  grpPath?: number[];
  /** Its group's name (Slides: PowerPoint's Selection Pane), the same on every member, where it was given one. */
  grpName?: string;
  /** Place in the drawing order set by Format > Order (higher is in front); not set keeps the usual layers (issue #406, editor/stacking.ts). */
  stack?: number;
  tail: Vec;
  head: Vec;
  headStyle: ArrowHead;
  tailStyle: ArrowHead;
  /** Solid, hollow or open (angle) heads. */
  headType: 'solid' | 'hollow' | 'angle';
  line: 'solid' | 'dashed' | 'bold' | 'wavy';
  noGo: boolean;
  /** How a no-go arrow is struck out: a cross (the default) or a hash of two slanted strokes. */
  noGoKind?: 'hash';
  /** A dipole arrow: a short stroke across the shaft near the tail makes its plus end. */
  dipole?: boolean;
  /** Equilibrium arrows: two half-headed shafts. */
  equilibrium: boolean;
  /** A bold shaft's width and a dashed shaft's dash length from ChemDraw (its BoldWidth and HashSpacing); missing, this program's own. */
  boldWidth?: number;
  hashSpacing?: number;
  /** Distance between two parallel shafts (a retrosynthetic arrow), in points; absent for one shaft. */
  shaftSpacing?: number;
  /** For curved arrows: signed sweep of the arc in radians (0 = straight). */
  sweep: number;
  headLength: number;
  headWidth: number;
  /**
   * How far back from its point a solid head's notch is, as a part of its length (ChemDraw's
   * ArrowheadCenterSize over HeadSize: 1 a plain triangle), its sides curving into it as ChemDraw
   * draws them; missing, 0.75 with straight sides.
   */
  headCenter?: number;
  color?: string;
  /** Line width when it differs from the document's. */
  lineWidth?: number;
  /**
   * A reaction arrow's roles as they were stored (read from a file, set by Clean Up Reaction, or
   * chosen by hand); without them they are worked out from where things sit (chem/reaction.ts).
   */
  step?: StepRoles;
  /** A small arrow a catalytic cycle drew to bring a reagent into this arrow's step (or take a by-product out). */
  reagentFor?: number;
  /** A connector's tail and head stuck to shapes' connection points: they follow the shapes. */
  from?: Glue;
  to?: Glue;
  /** Drawn with right-angled bends (an elbow connector). */
  elbow?: boolean;
  /** How this step animates (Chemistry > Animate > Animate Reaction): the atom pairing and moves chosen for it. */
  morph?: MorphStep;
  /**
   * A curved arrow drawn along Bézier curves instead of an arc (an S-shaped arrow: one curve
   * whose two control points lie on opposite sides). The control points (and the joins between
   * curves) after the tail, in the frame of the line from tail to head: x along it, y across it
   * (towards perp of that line), both as fractions of its length. Two per curve plus a join
   * between curves; the arrow follows its ends this way, as an arc does with its sweep.
   */
  bez?: Vec[];
  /**
   * ChemDraw's arc of an ellipse that `bez` was made from, in the same frame as `bez`: its centre,
   * the ends of its major and minor half-axes, and its AngularSize (degrees, as the file has it).
   * Good only while `bez` is still that arc (arrowEllipse in objects.ts checks).
   */
  ellipse?: { center: Vec; major: Vec; minor: Vec; angular: number };
  /** What an electron-pushing arrow's ends are stuck to, so they follow the structure when it moves. */
  pin?: { tail?: Pin; head?: Pin };
  /** Bent by hand: it keeps its curve when the structure changes, rather than finding its own way round. */
  bent?: boolean;
  /** Its text above and below set for this arrow alone: how each side lines up, and whether its dashed text guides show. */
  textLook?: ArrowTextLook;
  /**
   * What kind of arrow it is, chosen by hand (side panel Type, right-click Arrow Type); left out,
   * it follows from how the arrow is drawn (chem/reaction.ts arrowKind).
   */
  kind?: ArrowKind;
}

/**
 * Reaction: a step, whose starting materials, products and conditions are worked out from where
 * they sit. Mechanism: a curved arrow that moves electrons. Plain: anything else (resonance,
 * retrosynthetic, dipole), which only lines up with the structures before and after it.
 */
export type ArrowKind = 'reaction' | 'mechanism' | 'plain';

/** A line of text beside a reaction arrow: above it, below it, or the Results line under the text below (yield, ee, dr). */
export type ArrowTextSide = 'above' | 'below' | 'results';

/**
 * One arrow's own settings for its text. Each is left out to follow the drawing: the drawing
 * style's alignment (left for a numbered list of steps), and guides only on plain reaction arrows.
 */
export interface ArrowTextLook {
  align?: Partial<Record<ArrowTextSide, 'left' | 'center' | 'right'>>;
  /** Show (true) or hide (false) the dashed boxes for typing text above and below it. */
  guides?: boolean;
}

/**
 * Where something is stuck to a structure (an arrow's end, a lone pair or charge on an atom):
 * a point held in the frame of up to three atoms (the one it is on, one that sets the direction
 * and one that tells a mirror image apart), so it moves, turns and flips with them.
 */
export interface Pin {
  /** What it sits on: an atom (or the lone pair drawn on it), a bond, or the gap where a bond will form. */
  on: 'atom' | 'bond' | 'gap';
  /** The atoms whose places frame it: the atom (or a bond's or gap's two ends), then the ones that set direction and handedness. */
  ref: number[];
  /** The point in that frame, in lengths of the line from the first atom to the second (points when there is no second). */
  at: Vec;
  /** Which side the third atom was on when it was stuck (+1 or −1), to see a mirror image. */
  hand: number;
  /** Where the point was when it was last put in place: when it is elsewhere, it was moved by hand. */
  was: Vec;
  /**
   * On an atom: the length of the line from the first atom to the second when it was stuck, which
   * `at` is measured in from then on, so the point keeps its distance from the atom when that bond
   * is stretched (a lone pair or an orbital's lobes stay on the atom). Not set on a bond or gap.
   */
  len?: number;
  /**
   * Which way the thing points in the same frame (a lone pair's two dots, an orbital's lobe), so
   * it turns with its atoms as well as going with them. Not set for things that point no way.
   */
  dir?: Vec;
  /**
   * With `dir`: which way the line from the first atom to the second ran on the page when it was
   * last put in place, so a turn of its atoms about it (a dz² ring's neighbours turning round its
   * middle, where it stays put) is told from a turn of the thing itself by hand.
   */
  turn?: Vec;
  /**
   * An orbital's part on a structure turned in perspective: which way the orbital points (and, for one
   * that isn't round, its other axis) as a unit vector in the 3-D frame of the same atoms
   * (chem/orbital-follow.ts), so it turns with them out of the page too.
   */
  dir3?: number[];
  right3?: number[];
}

/**
 * A reaction step's animation settings, in atom ids: pairs chosen by hand (starting material
 * atom, product atom), 1,2-shifts (bond u–v walks its v end onto dest) and double-bond lines
 * that slide onto another bond.
 */
export interface MorphStep {
  pairs?: [number, number][];
  /** Use exactly these pairs; otherwise they are fixed points and the rest is matched. */
  exact?: boolean;
  shifts?: [number, number, number][];
  slides?: [[number, number], [number, number]][];
}

/** Where a connector's end is stuck: a shape and its connection point (0 top, 1 right, 2 bottom, 3 left). */
export interface Glue { shape: number; port: number }

/**
 * The parts of one reaction step, as references: 'a12' the structure holding atom 12, 'c5'
 * caption 5, 's7' shape 7.
 */
export interface StepRoles {
  reactants: string[];
  products: string[];
  /** Conditions above and below the arrow. */
  above: string[];
  below: string[];
  /** The + signs between starting materials or products. */
  plusses?: string[];
  /** Written inside a catalytic cycle beside the arrow: the step's name (oxidative addition, OA). */
  inside?: string[];
  /** Chosen by hand: Clean Up Reaction keeps these instead of working the roles out again. */
  manual?: boolean;
  /** Per-step override for showing incoming/outgoing reagent arrows on a cycle step; falls back to the scheme's `reagentArrows` when undefined. */
  reagentArrows?: boolean;
}

/**
 * What a part of an orbital remembers (Shape.orb): the orbital's type, phases and which phase is
 * shaded, and which of its shapes this one is (its place in orbitalShapes' list). Where it is, which
 * way it points and how big it is are read from the shapes themselves, so turning, moving or
 * resizing it by hand is kept when it is changed.
 */
export interface OrbitalTag {
  kind: string;
  look: string;
  /** Lobes in a few flat tones ('matte') or with a light on them ('3d', Glossy), or a π system's orbital as one blended surface ('mo'); not set for lobes as in a line drawing. */
  style?: 'matte' | '3d' | 'mo';
  flip?: boolean;
  colours?: [string, string];
  part: number;
  /**
   * Which orbital the part belongs to: the same number on every part of one orbital, a different one
   * on each orbital in the drawing (new in a copy: freshGroups). Not set in a file written before it
   * was kept, where the parts' order and numbers tell (chem/orbitals.ts orbitalParts).
   */
  id?: number;
  /**
   * Seen in perspective: which way the orbital points, as a unit vector on the page (x right, y down,
   * z toward the reader), and its other axis where it isn't round (a cloverleaf d). Not set for one that
   * lies in the page.
   */
  up?: number[];
  right?: number[];
  /** Its direction was set by hand: it turns with the structure, and is not stood up again on its atom's plane. */
  fixed?: boolean;
  /** This part is nearer the reader than the structure, and is drawn over it. */
  front?: boolean;
  /** Seen in perspective: see-through, for the label it lies over (or, of a π system, as its other lobes are where their saturation is compared). */
  veil?: boolean;
  /** All of it is drawn behind the structure, wherever its lobes are in space. */
  behind?: boolean;
  /** A p orbital seen in perspective whose lobes are drawn at their full length, facing the viewer, whatever the angle they are seen at (a π system's: PiTag.side). */
  face?: boolean;
  /** How far from its atom this lobe starts, clear of the label (chem/orbitals.ts labelGap). Not set for one on no atom, or drawn before lobes kept off labels. */
  gap?: number;
  /** A π system's orbital (kind 'pi'; chem/pi-orbitals.ts): the same on every part but for `c`, `e` and `h`, which are its atom's. */
  pi?: PiTag;
}

/** What each part of a π system's orbital remembers. Its atoms are the ones its parts are pinned to: parts 2i and 2i+1 are the two lobes on atom i. */
export interface PiTag {
  /** Which orbital is shown, from 0 for the lowest; −1 for the p orbitals before they mix. */
  level: number;
  /** Its coefficient on this atom. */
  c: number;
  /** The lobes face the viewer: drawn at their full length whatever the angle they are seen at, and on a flat drawing up the page, or across a bond or chain that runs up it. */
  side?: boolean;
  /** Every lobe the same size, whatever its coefficient. */
  equal?: boolean;
  /** The lobes are the more saturated the larger their coefficient is: the coefficients at the low and the high end of the gradient. */
  tone?: [number, number];
  /** Those are the orbital's own smallest and largest, whichever orbital is shown. */
  rel?: boolean;
  /** The coefficient that was at the high end before, for when they aren't any more. */
  top?: number;
  /** How saturated and how see-through the lobes are at the low end, then at the high one (0 to 1), where it isn't the usual. */
  ends?: number[];
  /** The lobes start at the middle of their atom, over its label, the near ones see-through; else clear of the label. */
  center?: boolean;
  /** Its place among the object's lobes from the back to the front, as they were drawn: they are put in order again once another is right, and not for one moved by hand. */
  rank?: number;
  /** Lobes sized by coefficient: those shorter than this share of the largest are left out. */
  cut?: number;
  /** Which atoms have their coefficient written beside them: those with no lobe for their coefficient (or that the blended surface leaves out), or all. Not set in a drawing made before there were any. */
  coef?: 'none' | 'left' | 'all';
  /** One of those numbers, not a lobe. */
  mark?: boolean;
  /** Where that number was put, as its pin has it (Pin.at): one that is elsewhere was moved by hand, and stays. */
  at?: [number, number];
  /** Only these atoms of a longer π system, picked by hand. */
  part?: boolean;
  /** Deleted by hand: a part with nothing to see, so the object still knows the atom. */
  off?: boolean;
  /** Perspective: nearer lobes are drawn larger. */
  near?: boolean;
  /** The sizes of the farthest and the nearest lobes, as shares of their usual size, where they aren't the usual ones. */
  scale?: [number, number];
  /** With no perspective: the size of every lobe, as a share of its usual size, where it isn't that. */
  all?: number;
  /** The π bonds under the orbital are drawn as single bonds (Bond.sigma). */
  sigma?: boolean;
  /** Perspective, and glossy lobes: how near the reader its atom is in the molecule, from −1 (farthest) to 1. */
  d?: number;
  /** The blended surface's own see-through amount, 0 to 1. */
  clear?: number;
  /** A part of the blended surface, not a lobe: which one (chem/pi-orbitals.ts), the lobe length it was drawn for and how wide it was then. */
  sheet?: number;
  size?: number;
  w?: number;
  /** Set by hand: this atom's π electrons and h, the bonds' k (by the atoms' places), the electrons in all, and the other set of published values. */
  e?: number;
  h?: number;
  k?: number[][];
  electrons?: number;
  set?: string;
}

/** Lines or dots over a fill (Style panel > Pattern). */
export type Pattern = 'hatch' | 'backhatch' | 'crosshatch' | 'horizontal' | 'vertical' | 'grid' | 'dots' | 'dense-dots';

export interface Shape {
  /** Auto-Animate Steps: things with the same piece number move as one piece in the slide show (and are one picture in PowerPoint). */
  piece?: number;
  /** Ink that was renamed: the pen it was drawn with, which its name said before (design/ink.ts). */
  pen?: 'pen' | 'highlighter';
  /** Part of a ChemDraw object from PowerPoint: saved back to PowerPoint as that object, which opens in ChemDraw (OleMark). */
  ole?: OleMark;
  /**
   * A box, oval or line drawn in PowerPoint (read from a slide, where it was a shape of its own):
   * saved back to PowerPoint as its own shape, never into a structure's picture beside it.
   */
  ppt?: boolean;
  id: number;
  /** The group it belongs to (Format > Group); things with the same number move and select together. */
  grp?: number;
  /** Groups inside groups as ChemDraw keeps them (outermost first; grp is the first), for writing the nesting back. Set only when nested. */
  grpPath?: number[];
  /** Its group's name (Slides: PowerPoint's Selection Pane), the same on every member, where it was given one. */
  grpName?: string;
  /** Place in the drawing order set by Format > Order (higher is in front); not set keeps the usual layers (issue #406, editor/stacking.ts). */
  stack?: number;
  kind: 'line' | 'rect' | 'oval' | 'symbol' | 'bracket' | 'picture' | 'table' | 'geo' | 'ring';
  /**
   * A ring's fill (Chemistry > Highlight and Fill > Fill Rings): the ring's atoms in order. The fill follows them, and
   * goes when one of them goes. `poly` is where their centres were at the last change.
   */
  ring?: number[];
  poly?: { x: number; y: number }[];
  /** A lone pair, radical dot or circled charge stuck to its atom: it goes where the atom goes. */
  pin?: Pin;
  /** A design shape (kind 'geo'): which one, from the shape library (design/geo.ts). */
  geo?: string;
  /**
   * A PowerPoint shape's adjust values (its corner size, an arrow's head, a star's depth: prstGeom's
   * avLst, ECMA-376 Part 1 §20.1.9.5), as the file wrote them for that preset (`prst`), written back
   * while the shape is still that preset. Not drawn here (the library's shape is drawn as it is).
   */
  adjust?: { prst: string; gd: string };
  /** ChemDraw's orbital (an oval it draws as an orbital lobe or s orbital): its OrbitalType, kept for writing back. */
  orbital?: string;
  /** A part of an orbital drawn with Chemistry ▸ Orbital (chem/orbitals.ts): how it was asked for, so it can be changed later. */
  orb?: OrbitalTag;
  /** Text inside a design shape: wraps to the shape's text area and moves with it. */
  text?: { runs: TextRun[]; paras?: ParaStyle[] };
  /**
   * The direction the text of a PowerPoint shape runs in its file (bodyPr's `vert`, ECMA-376 Part 1
   * 20.1.10.82 ST_TextVerticalType), where that is not `horz`. Text stacked letter under letter is
   * shown here running across, and the direction is written back with the shape, so a file that
   * comes back to PowerPoint still has it.
   */
  textDir?: string;
  /** Text inside a design shape: across (centred unless set) and up and down (middle unless set). */
  textAlign?: Justify;
  textValign?: 'top' | 'middle' | 'bottom';
  /** Outline width in points, when not the drawing's line width; 0 for no outline. */
  lineWidth?: number;
  /** See-through amount of the fill, 0 (solid) to 1 (clear). */
  transparency?: number;
  /** See-through amount of the outline of a box, oval, line or design shape, 0 (solid) to 1 (clear). */
  lineTransparency?: number;

  /** x1, y1 is the top left corner; for a table x2, y2 follow from its layout and are kept up to date when it changes. */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /**
   * Boxes, ovals, design shapes and pictures (see turnsFreely): turned this many degrees
   * clockwise about the middle of x1..y2, as PowerPoint turns shapes. x1..y2 stay the box before it is turned.
   */
  rot?: number;
  /**
   * Design shapes and pictures: mirrored left for right (flipH) or top for bottom (flipV) in their
   * box, before they are turned (PowerPoint's flipH and flipV). Text in a shape is not mirrored.
   */
  flipH?: boolean;
  flipV?: boolean;
  dashed?: boolean;
  /** A dashed outline's dash length from ChemDraw (its HashSpacing); missing, this program's own. */
  hashSpacing?: number;
  /** A line drawn as a row of round dots (with `dashed` too, for programs that only know dashes). */
  dotted?: boolean;
  filled?: boolean;
  /**
   * How a filled shape is filled: evenly (absent), a light tint, shaded light to dark, or a
   * gradient from the fill colour to `fill2` (across at `gradAngle` degrees, or out from the middle).
   */
  fill?: 'faded' | 'shaded' | 'gradient';
  fill2?: string;
  /** The gradient's direction in degrees: 0 left to right, 90 top to bottom. */
  gradAngle?: number;
  gradRadial?: boolean;
  /** An orbital lobe's shaded fill in this many flat tones (2 to 32), one beside the other, as if drawn by hand; not set for one that changes evenly. Other shapes keep it without a use for it. */
  shadeSteps?: number;
  /** Lines or dots drawn over the fill (or on their own when there is no fill): hatching, stippling. */
  pattern?: Pattern;
  /** The pattern's colour (the outline colour when not given) and its spacing in points. */
  patternColor?: string;
  patternSize?: number;
  /** See-through amount of the pattern, 0 (solid, when not given) to 1 (clear). */
  patternTransparency?: number;
  /**
   * A ring fill's pattern keeps clear of the bonds and the inner lines of double bonds (true), or
   * runs right up to the ring's bonds and under its double bonds (absent, the default).
   */
  patternClear?: boolean;
  /** Fill colour, when it differs from the outline colour (the outline is then drawn too). */
  fillColor?: string;
  /**
   * ChemDraw's FadePercent the fill was read from (tenths of a percent of the colour). Several
   * values give the same tint here but not in ChemDraw's drawing, so it is written back while the
   * fill is still that tint of the colour.
   */
  fade?: number;
  rounded?: boolean;
  /** Corner radius of a rounded box, in points (ChemDraw's default is six line widths). */
  radius?: number;
  /** Boxes, design shapes and ring fills: a drop shadow down and to the right. */
  shadow?: boolean;
  /**
   * Ring fills: each ring of a fused system casts its own shadow, onto its neighbours' fills too
   * (true), rather than the system casting one round its outer edge (absent, the default).
   */
  shadowBetween?: boolean;
  /**
   * How far the shadow sticks out, in points (a box's default is four line widths, ChemDraw's; a
   * ring fill's is that of a highlight's shadow).
   */
  shadowSize?: number;
  /** Design shapes and ring fills: the shadow's colour, how dark it is (0 to 1), which way it falls (degrees, 45 down and to the right) and its blur in points. */
  shadowColor?: string;
  shadowOpacity?: number;
  shadowAngle?: number;
  shadowBlur?: number;
  /** Design shapes: PowerPoint's Shape Effects (a glow round the outside, soft edges, a bevel, a reflection below) and a picture for the fill. */
  glow?: ShapeGlow;
  /** How far in from the edge the fill fades away, in points. */
  softEdge?: number;
  bevel?: ShapeBevel;
  reflection?: ShapeReflection;
  picFill?: PicFill;
  bold?: boolean;
  symbol?: string;
  bracket?: 'square' | 'round' | 'curly';
  /** Brackets: draw both halves of the pair. */
  pair?: boolean;
  /**
   * Brackets drawn as a pair with the bracket tool: both halves carry the same number, and a click
   * on one selects the other too (editor/groups.ts bracketPartner).
   */
  bracketPair?: number;
  /**
   * Brackets: the label of a repeat group, shown by the bracket's lower end: n (or another letter)
   * for a polymer's repeat unit, or a number for a group repeated that many times (chem/polymer.ts).
   */
  repeat?: string;
  /** The repeat label's own look in the file it came from (a bold blue 4): colour, ChemDraw face bits and size in points. */
  repeatLook?: { color?: string; face?: number; size?: number };
  /** Brackets: the warning on this one (a repeat label with no partner facing it) was ignored by the person. */
  ignoreWarnings?: boolean;
  /** Which of its warnings are ignored (as an atom's `ignored`). */
  ignored?: Record<string, string>;
  /** Stands in for a picture in a ChemDraw file, which is kept as it was when saving. */
  picture?: boolean;
  /**
   * A ChemDraw TLC plate or spectrum read from a file, shown as its picture (`src`): saving as
   * CDXML writes the ChemDraw object itself back, moved or sized with the picture, so ChemDraw can
   * still edit it (src/io/chemdraw-objects.ts).
   */
  cdObject?: CdObject;
  /** A picture: its image as a data URL (PNG, JPEG, GIF or SVG); x1..y2 is where it shows. */
  src?: string;
  /** Picture size in pixels (for the crop and for saving). */
  px?: { w: number; h: number };
  /**
   * A picture that is another program's object from PowerPoint (an Excel worksheet, a Word
   * document, a PDF…): the object's file, saved back as that object, which PowerPoint shows as
   * this picture and opens in its program.
   */
  embed?: Embedded;
  /**
   * A video or sound shown in the picture's place (an animation put on a slide, or Insert >
   * Video or Audio): the file as a data URL. `src` is the video's first frame (a speaker for a
   * sound), shown where it can't play. See Media for how it plays.
   */
  video?: Media;
  /**
   * What a click on it does in the slide show (an action button, a zoom, any shape): a link as
   * text links have them (links.ts): a slide, a show jump (#next, #return…), a web page or file.
   */
  link?: string;
  /**
   * A picture that is a Slide Zoom (Insert > Zoom): a picture of the slide `link` goes to. In
   * the show a click zooms into that slide; with `back`, the show comes back here after it (a
   * Summary Zoom's part runs on to the slide `to` first). `summary`: one of a Summary Zoom's
   * parts, each the section that starts at its slide; saved as PowerPoint's Summary Zoom.
   */
  zoom?: { back?: boolean; to?: string; summary?: boolean };
  /** Parts of a picture cut off, as fractions of its width and height from each side. */
  crop?: { l: number; t: number; r: number; b: number };
  /**
   * A slide's picture put in one of its layout's picture placeholders (PowerPoint's picture button
   * in Picture with Caption), by the placeholder's place in the layout's list (LayoutDef.pics):
   * saved as that placeholder's picture.
   */
  phPic?: number;
  /** A picture's frame, corners and shadow (PowerPoint's Picture Styles). */
  look?: PictureLook;
  /** A picture's corrections, colour, see-through amount, background taken out and the shape it is cut to (Picture Format). */
  fx?: PictureFx;
  color?: string;
  z?: number;
  /**
   * Alt text (Alt Text…): what a picture, chart or shape shows, for people who can't see it
   * (screen readers). Saved as its description in Word, PowerPoint and Excel.
   */
  alt?: string;
  /** Its name in the Layers panel (Design mode). */
  name?: string;
  /** Hidden (Layers panel): not drawn, printed or picked. */
  hidden?: boolean;
  /** Locked (Layers panel): drawn, but can't be picked or moved by clicking. */
  locked?: boolean;
  /** A table: its cells, column widths and rules (see table.ts). */
  table?: TableData;
  /**
   * A picture that is a chart (Insert > Chart): the chart and its data, drawn live in the
   * picture's box; `src` is a copy of it as a bitmap for programs that can't draw charts.
   */
  chart?: ChartBox;
  /**
   * A picture that is an equation (Insert > Equation on slides and designs): its LaTeX, laid out
   * live to fit the picture's box; `size` is its text size at its own size, in points. `src` is a
   * copy of it as an SVG for exports and for programs that can't lay out equations.
   */
  math?: ShapeMath;
  /**
   * A frame round other things (Chemistry > Labels and Numbers > Add Frame): what it surrounds (whole structures for
   * the atoms), the gap it keeps round them in points, and whether it follows them (grows,
   * shrinks and moves as they change). Moving or resizing the frame by hand stops it following.
   */
  frame?: Frame;
  /**
   * A frame's drawing whose texts were changed in another program (ChemDraw) in a way its settings
   * can't follow: shown as that program left it, the settings kept; an edit that redraws it from
   * the settings goes ahead in its own undo step and clears this (G1-13, review F1d-R01).
   */
  editedOutside?: boolean;
  /** An energy diagram's numbers and look, kept on the invisible frame round its drawing (design/energy.ts). */
  energy?: EnergyData;
  /** A Newman or sawhorse projection's groups, look and the bond it shows, kept on the invisible frame round it (design/newman.ts). */
  newman?: NewmanData;
  /** A torsional energy chart's curve, look and the bond it shows, kept on the invisible frame round it (design/torsion.ts). */
  torsion?: TorsionData;
  /** A TLC plate's or gel's lanes and look, kept on the invisible frame round its drawing (design/plates.ts). */
  plate?: PlateData;
  /** A SmartArt-style diagram's text and look, kept on the invisible frame round its shapes (design/diagrams.ts). */
  diagram?: DiagramData;
  /** A Smart Scheme's layout, kept on the invisible frame round the scheme (chem/smart-scheme.ts). */
  smart?: SmartData;
  /**
   * A Smart Scheme species waiting for its structure: a dashed box to draw in, or to select and
   * paste into. `runs` is the text label it had, so it can go back to that.
   */
  holder?: { runs?: TextRun[] };
  /**
   * A frame drawn from data (energy diagram, plate, Newman, torsion chart, diagram): its labels
   * as last drawn, so looks set on them by hand afterwards are told from the drawing's own and
   * kept when it is drawn again (design/frame-labels.ts).
   */
  madeLabels?: MadeLabel[];
}

/** A label as a frame drawn from data made it: its words and their runs. */
export interface MadeLabel { text: string; runs: TextRun[]; /** An atom's label (a sawhorse's group), not a caption's words. */ atom?: true }

/**
 * The kinds of drawing kept as data on an invisible frame round what it draws: an energy diagram,
 * a SmartArt-style diagram, a TLC plate, gel or MO diagram, a Smart Scheme, a Newman or sawhorse
 * projection, a torsion chart. Every place that treats such a frame apart from an ordinary
 * rectangle (Format Painter, the Style panel, Action Settings) asks `isDataFrame`.
 */
export const DATA_FRAME_KINDS = ['energy', 'diagram', 'plate', 'smart', 'newman', 'torsion'] as const;
export type DataFrameKind = (typeof DATA_FRAME_KINDS)[number];

/** Which kind of drawing kept as data this shape is the frame of, or null for any other shape. */
export function dataFrameKind(s: Pick<Shape, DataFrameKind>): DataFrameKind | null {
  return DATA_FRAME_KINDS.find((k) => s[k] !== undefined) ?? null;
}

/** Is this shape the invisible frame of a drawing kept as data (its fill and outline aren't its own)? */
export const isDataFrame = (s: Pick<Shape, DataFrameKind>): boolean => dataFrameKind(s) !== null;

/** Can a click on this shape do something in the slide show (Action Settings)? A design shape, an action button, or a plain box or oval; not a diagram, a table, or a frame round other things. */
export const takesAction = (s: Shape): boolean => (s.kind === 'geo' || ((s.kind === 'rect' || s.kind === 'oval') && !s.picture && !s.frame)) && !isDataFrame(s);

/**
 * Can this shape be turned to any angle (Slides and Design, and an orbital's lobes anywhere),
 * keeping its box and turning it as a whole? (An orbital's lobe stuck to its atom turns too.)
 */
export function turnsFreely(s: Pick<Shape, 'kind' | 'chart' | 'table' | 'ring' | 'frame'> & { orb?: OrbitalTag }): boolean {
  // (a coefficient written beside an atom stays upright, as the atoms' labels do)
  if (s.orb?.pi?.mark) return false;
  return (s.kind === 'rect' || s.kind === 'oval' || s.kind === 'geo' || s.kind === 'picture') && !s.chart && !s.frame;
}

/**
 * Whether Flip Horizontal and Flip Vertical mirror it (Shape.flipH, flipV): design shapes and plain
 * pictures. An equation, a ChemDraw object, a TLC plate, gel or crystal structure, a chart, a video
 * and a zoom are drawn from what they hold, or saved without a flip, so they only move.
 */
export function flipsFreely(s: Shape): boolean {
  if (!turnsFreely(s)) return false;
  if (s.kind === 'geo') return true;
  return s.kind === 'picture' && !s.math && !s.cdObject && !s.plate && !s.video && !s.zoom && !s.ole;
}

/**
 * How a video or sound on a slide plays (PowerPoint's Playback tab). Left out, a setting is as an
 * animation put on a slide has always played: by itself as the slide comes in, round and round,
 * at full volume.
 */
export interface Media {
  /** The file, as a data URL (video/mp4, audio/mpeg…). */
  src: string;
  /** Play once rather than round and round until the slide changes (Loop until Stopped off). */
  once?: boolean;
  /** A sound: nothing to see but its icon. */
  audio?: boolean;
  /** Seconds cut off its start and its end (Trim). */
  trimStart?: number;
  trimEnd?: number;
  /** Seconds it fades in over at the start, and out over at the end. */
  fadeIn?: number;
  fadeOut?: number;
  /** When it starts: by itself as the slide comes in (absent) or when it is clicked in the show. */
  start?: 'auto' | 'click';
  /** Volume, 0 to 1 (absent: full); `mute` silences it. */
  vol?: number;
  mute?: boolean;
  /** Back to its first frame when it has played (Rewind after Playing). */
  rewind?: boolean;
  /** A sound's icon isn't shown in the slide show (Hide During Show). */
  hide?: boolean;
  /** A sound keeps playing when the show goes on to the next slides (Play Across Slides). */
  across?: boolean;
  /** Narration recorded for the slide (Slide Show > Record): left silent when the show is set up without narration. */
  narration?: boolean;
  /** A video fills the screen while it plays (Play Full Screen). */
  full?: boolean;
  /** How long it is, in seconds, when known. */
  length?: number;
}

/** An equation on a slide or design: LaTeX, its text size in points, colour and font. */
export interface ShapeMath { tex: string; size: number; color?: string; font?: string }

/**
 * A picture's frame, corners and shadow. The line is drawn centred on the picture's edge, as
 * PowerPoint draws a picture's border.
 */
export interface PictureLook {
  /** A line round it, this many points wide, in `lineColor` (black when not set). */
  line?: number;
  lineColor?: string;
  /** Rounded corners: the radius as a fraction of the shorter side (0 to 0.5), as PowerPoint keeps it. */
  round?: number;
  /** A shadow down and to the right: soft (blurred) or hard (sharp). */
  shadow?: 'soft' | 'hard';
}

/**
 * How a picture is changed for showing (Picture Format), as PowerPoint and Word keep it: the
 * picture's own data is never changed, so every setting can be changed back.
 */
/** A glow round a shape: its colour, how far it reaches (points) and how see-through it is (0 solid to 1 clear). */
export interface ShapeGlow { color: string; size: number; transparency: number }

/** PowerPoint's bevel shapes (its names for them). */
export type BevelKind = 'circle' | 'relaxedInset' | 'cross' | 'coolSlant' | 'angle' | 'softRound' | 'convex' | 'slope' | 'divot' | 'riblet' | 'hardEdge' | 'artDeco';

/** A raised edge round the top of a shape: which kind, how wide and how high, in points. */
export interface ShapeBevel { kind: BevelKind; w: number; h: number }

/**
 * A reflection below a shape: how much of the shape shows (0 to 1 of its height), how solid it
 * starts (0 to 1), how far below the shape it is and how blurred, in points.
 */
export interface ShapeReflection { size: number; opacity: number; dist: number; blur?: number }

/** A picture filling a shape, stretched to the shape's box, and how see-through it is (0 solid to 1 clear). */
export interface PicFill { src: string; px?: { w: number; h: number }; transparency?: number }

export interface PictureFx {
  /** Brighter (up to 1) or darker (down to -1). */
  bright?: number;
  /** More contrast (up to 1) or less (down to -1). */
  contrast?: number;
  /** Sharper (up to 1) or softer (down to -1). */
  sharpen?: number;
  /** Shown in other colours: greys, sepia, washed out, black and white, or two colours of one's own. */
  recolor?: Recolor;
  /** See-through amount of the whole picture, 0 (solid) to 1 (clear). */
  alpha?: number;
  /** One colour made see-through (PowerPoint's Set Transparent Color), as #rrggbb. */
  clear?: string;
  /** The background taken out (Remove Background). */
  bg?: BackgroundRemoval;
  /** The shape the picture is cut to, by PowerPoint's name for it (design/geo.ts); a rectangle when not set. */
  shape?: string;
  /** The cut shape's adjust values (a star's depth, an arrow's head: prstGeom's avLst) as the file wrote them for that preset, written back while the picture is still cut to it. Not drawn here. */
  shapeAdj?: { prst: string; gd: string };
}

/**
 * A picture shown in other colours. `bw` is black and white, split at `level` (0 to 1, a half
 * when not set); `tint` runs from `dark` in the shadows to `light` in the highlights.
 */
export type Recolor =
  | { kind: 'grey' }
  | { kind: 'sepia' }
  | { kind: 'washout' }
  | { kind: 'bw'; level?: number }
  | { kind: 'tint'; dark: string; light: string };

/**
 * Remove Background: what touches the picture's edges (and the `drop` marks), and is near in
 * colour, goes; what touches a `keep` mark stays. Marks are points as fractions of the whole
 * picture's width and height (before cropping). `tol` is how near a colour counts (0 to 1, 0.12 when not set).
 */
export interface BackgroundRemoval {
  tol?: number;
  keep?: [number, number][];
  drop?: [number, number][];
}

/** The two picture shadows: how far down and right, how blurred and how dark, in points (as in Document mode). */
export const PICTURE_SHADOWS: Record<'soft' | 'hard', { off: number; blur: number; alpha: number }> = {
  soft: { off: 3, blur: 6, alpha: 0.35 },
  hard: { off: 3, blur: 0, alpha: 0.5 },
};

/** Ready-made picture looks (Picture Format > Styles); each can be changed afterwards in the panel. */
export const PICTURE_STYLES: { id: string; name: string; look: PictureLook | undefined }[] = [
  { id: 'none', name: 'No frame', look: undefined },
  { id: 'thin', name: 'Thin line', look: { line: 1, lineColor: '#000000' } },
  { id: 'grey', name: 'Gray line', look: { line: 1.5, lineColor: '#7f7f7f' } },
  { id: 'thick', name: 'Thick line', look: { line: 4, lineColor: '#000000' } },
  { id: 'white', name: 'White frame', look: { line: 10, lineColor: '#ffffff', shadow: 'soft' } },
  { id: 'black', name: 'Black frame', look: { line: 10, lineColor: '#000000' } },
  { id: 'soft', name: 'Soft shadow', look: { shadow: 'soft' } },
  { id: 'hard', name: 'Hard shadow', look: { shadow: 'hard' } },
  { id: 'rounded', name: 'Rounded corners', look: { round: 0.08 } },
  { id: 'rounded-shadow', name: 'Rounded with shadow', look: { round: 0.08, shadow: 'soft' } },
  { id: 'rounded-line', name: 'Rounded with line', look: { round: 0.08, line: 1.5, lineColor: '#404040' } },
];

/** The corner radius of a picture with this look, in points, for a picture w × h. */
export function pictureRadius(look: PictureLook | undefined, w: number, h: number): number {
  return Math.max(0, Math.min(0.5, look?.round ?? 0)) * Math.min(Math.abs(w), Math.abs(h));
}

/** One cell of a table. */
export interface TableCell {
  runs: TextRun[];
  paras?: ParaStyle[];
  /** This cell's own alignment, in place of its column's. */
  align?: Justify;
  /** Number of columns the cell spans (the cells it covers are left empty). */
  span?: number;
  /** Number of rows the cell is merged down over (the cells it covers below are left empty). */
  rowSpan?: number;
  /** The cell's background colour (Word's shading; on slides, over the table style's own). */
  fill?: string;
  /** Slides and drawings: the cell shows no fill where its table style gives one (PowerPoint's Shading ▸ No Fill). */
  noFill?: true;
  /** Documents: where the text sits up and down in a cell taller than it (top when left out). */
  valign?: 'center' | 'bottom';
  /** Documents: the way its text runs in Word (w:textDirection), kept for Word; shown across here. */
  textDir?: 'tbRl' | 'btLr' | 'lrTbV' | 'tbRlV' | 'tbLrV';
  /** Drawings: room kept at the top of the cell for a structure dropped into it (its width and height, in points). */
  fig?: { w: number; h: number };
  /** Documents: the cell's own borders (Word's cell borders), over the table style's. */
  borders?: CellBorders;
  /** Documents: the cell's own margins, in place of the table's (left out sides keep the table's). */
  pad?: Partial<CellMargins>;
}

/** A border line in a document's table: Word's line kinds, its width in points and its colour. 'none' takes a line away. */
export interface BorderLine {
  style: 'none' | 'single' | 'double' | 'dotted' | 'dashed';
  w: number;
  color: string;
  /**
   * Documents: Word's own line kind (w:val, ECMA-376 Part 1 §17.18.2 ST_Border: thick, triple,
   * dotDash, wave...) where it isn't one drawn here, written back while the line is still drawn as
   * `style` (the kind it was read as).
   */
  word?: string;
}

export type BorderSide = 'top' | 'bottom' | 'left' | 'right';
export type CellBorders = Partial<Record<BorderSide, BorderLine>>;

/** Room inside a cell round its text, in points (Word's cell margins). */
export interface CellMargins { top: number; bottom: number; left: number; right: number }

/** Which parts of a table its style picks out (Word's Table Style Options). */
export interface TableLook {
  /** The heading rows (on unless turned off). */
  header?: boolean;
  /** The last row, as a total row. */
  total?: boolean;
  /** Every other row shaded (on unless turned off). */
  bandRows?: boolean;
  firstCol?: boolean;
  lastCol?: boolean;
  bandCols?: boolean;
}

/**
 * A table in a drawing or on a slide. It is never changed in place: every edit makes a new one,
 * so undo and the renderer's cached layouts can rely on it staying as it is.
 */
export interface TableData {
  /** Width of each column, in points. */
  cols: number[];
  /** The cells, row by row (every row has one cell per column). */
  rows: TableCell[][];
  /** How many rows at the top are headings. */
  head: number;
  /** ACS style (rules above and below the headings and under the last row), every cell boxed, or no lines. */
  lines: 'acs' | 'grid' | 'none';
  /** The width of those lines in points, when not the drawing's line width (a PowerPoint table's 2 pt borders). */
  lineW?: number;
  /**
   * Each cell's own borders as a PowerPoint file had them (their widths in points, 0 for none),
   * saved back while the table has the same rows and columns and its lines are still these
   * (a cell with heavier borders than the rest keeps them).
   */
  edges?: { left: number; top: number; bottom: number; right: number }[][];
  /** The table's rows, columns, joined cells, lines and style when `edges` were read (tableShapeKey): they count only while it is the same. */
  edgesKey?: string;
  /** How each column lines up (the first is left, the others centred, when not given). */
  align?: Justify[];
  /** Text size in points for runs that don't give one (the drawing's caption size when not given). */
  size?: number;
  /** The title above the table ("Table 1. Optimization of…") and the footnotes below it. */
  title?: TextRun[];
  notes?: TextRun[];
  /**
   * A table style, in place of `lines`: on slides and drawings one of PowerPoint's ("pp-medium2-1",
   * see deck/table-styles.ts); in documents Word's, by its style id (document/table-styles.ts).
   */
  style?: string;
  /** Slides and drawings: the color of a PowerPoint `style`, #rrggbb, where its deck's theme gives it another than Office's own. */
  styleColor?: string;
  /** Which parts the style picks out (PowerPoint's and Word's Table Style Options). */
  look?: TableLook;
  /** Documents: the margins of every cell (Word's default cell margins), when not the standard ones. */
  pad?: CellMargins;
  /** Each row's height, row by row (Word's row height; in drawings a ChemDraw table's row taller than its text); a row without one is as tall as its text. */
  rowH?: (RowHeight | null)[];
  /** Documents: the heading rows only look like headings; they aren't repeated at the top of each page (Word's Repeat Header Rows off). */
  noRepeat?: boolean;
  /** Documents: the width Word gives the table, when not its columns' total: a share of the text's width (in percent) or as its contents need ('auto'). */
  width?: 'auto' | { pct: number };
  /** Documents: how far the table is moved in from the left margin, in points (Word's Indent from left). */
  indent?: number;
  /** Documents: Word fits the columns to their contents (AutoFit), rather than keeping their widths. */
  autofit?: boolean;
  /** Documents: a table Word places on the page with the text going round it (a floating table); kept for Word, shown in its line here. */
  float?: TableFloat;
}

/** A row's height in a document's table, in points: at least that tall (the text may make it taller), or exactly that tall. */
export interface RowHeight {
  h: number;
  exact?: boolean;
}

/**
 * Where Word places a floating table (w:tblpPr), in points. Across, it is measured from the text's
 * column, the margin or the page (`hFrom`), at `x` or lined up as `xAlign` says; down, from the
 * paragraph after it, the margin or the page (`vFrom`), at `y` or as `yAlign` says. `left` to
 * `bottom` is the room kept between it and the text round it. Only what the file gave is set.
 */
export interface TableFloat {
  hFrom?: 'text' | 'margin' | 'page';
  vFrom?: 'text' | 'margin' | 'page';
  x?: number;
  y?: number;
  xAlign?: 'left' | 'center' | 'right' | 'inside' | 'outside';
  yAlign?: 'top' | 'center' | 'bottom' | 'inside' | 'outside' | 'inline';
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  /** Other floating tables may not overlap it (Word's Allow overlap off). */
  noOverlap?: boolean;
}

/** A drawing's page: the drawing area of one sheet of paper (inside its margins), in points. */
export interface PageSetup {
  w: number;
  h: number;
  /** The paper's name (Letter, A4…), for the Page Setup window. */
  name?: string;
  /** More pages are added when the drawing goes past the page; otherwise it is kept on the page when saved. */
  grow: boolean;
  /**
   * How many sheets across and down the document is at least (ChemDraw's document size in pages);
   * kept on the page (grow false), exactly how many it has.
   */
  across?: number;
  down?: number;
  /** The fixed edges the page grid doesn't grow past (page-grid.ts); missing, top and left. */
  walls?: PageWalls;
  /** One sheet of its own size, not paper: ChemDraw's poster document (DrawingSpace poster). */
  poster?: boolean;
}

/**
 * A drawing's fixed edges, as the first column (l) or row (t) of pages it may have, or the last
 * (r, b). An edge that isn't given grows as the drawing does.
 */
export interface PageWalls { l?: number; t?: number; r?: number; b?: number }

/** Paper sizes, as the area ChemDraw draws on (the paper less half-inch margins). */
export const PAPER: { name: string; label: string; w: number; h: number }[] = [
  { name: 'letter', label: 'US Letter (8.5 × 11 in)', w: 540, h: 720 },
  { name: 'a4', label: 'A4 (210 × 297 mm)', w: 523, h: 770 },
  { name: 'legal', label: 'US Legal (8.5 × 14 in)', w: 540, h: 936 },
  { name: 'a3', label: 'A3 (297 × 420 mm)', w: 770, h: 1118 },
  { name: 'a5', label: 'A5 (148 × 210 mm)', w: 348, h: 523 },
  { name: 'b5', label: 'B5 (176 × 250 mm)', w: 427, h: 637 },
  { name: 'tabloid', label: 'Tabloid (11 × 17 in)', w: 720, h: 1152 },
];

/**
 * A drawing kept to its pages (File > Page Setup, a set number of pages): moved back onto them
 * where it has gone past them and fits, as one undoable step. False when it is too big to fit.
 */
export function keepOnPage(doc: Doc): boolean {
  const p = doc.page, b = doc.bounds();
  if (!p || p.grow || !b) return true;
  // (the set number of pages across and down)
  const W = p.w * Math.max(1, p.across ?? 1), H = p.h * Math.max(1, p.down ?? 1);
  if (b.x2 - b.x1 > W || b.y2 - b.y1 > H) return false;
  const dx = b.x1 < 0 ? -b.x1 : b.x2 > W ? W - b.x2 : 0, dy = b.y1 < 0 ? -b.y1 : b.y2 > H ? H - b.y2 : 0;
  if (!dx && !dy) return true;
  doc.edit('Keep on Page', () => shiftDrawing(doc, dx, dy));
  return true;
}

/** Move the whole drawing. Call inside an edit. */
export function shiftDrawing(doc: Doc, dx: number, dy: number): void {
  doc.moveAtoms(new Set(doc.atoms.keys()), dx, dy);
  // (what is stuck to a structure moves with it, where it was put too, so it isn't taken as moved by hand)
  const d = { x: dx, y: dy };
  for (const c of [...doc.captions.values()]) doc.updateCaption(c.id, { x: c.x + dx, y: c.y + dy });
  for (const r of [...doc.arrows.values()]) doc.updateArrow(r.id, { tail: { x: r.tail.x + dx, y: r.tail.y + dy }, head: { x: r.head.x + dx, y: r.head.y + dy }, ...(r.pin ? { pin: shiftArrowPins(r.pin, d) } : {}) });
  for (const s of [...doc.shapes.values()]) doc.updateShape(s.id, { x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy, ...(s.poly ? { poly: s.poly.map((q) => ({ x: q.x + dx, y: q.y + dy })) } : {}), ...(s.pin ? { pin: shiftPin(s.pin, d) } : {}) });
}

export type Entity = Atom | Bond | Caption | Arrow | Shape;
/** One letter per entity type: atom, bond, caption, arrow (r), shape. */
/** What an undo step can hold: atoms, bonds, captions, arrows, shapes, and 'y' the drawing's settings (its style, its page as entry PAGE_ENTRY, its guides as entry GUIDES_ENTRY and its kept ChemDraw objects as entry KEPT_ENTRY). */
export type Kind = 'a' | 'b' | 'c' | 'r' | 's' | 'y';
/** The undo entry ('y' kind) that holds the drawing's page. */
const PAGE_ENTRY = 1;
const copyPage = (p: PageSetup | null): PageSetup | null => p && { ...p, ...(p.walls ? { walls: { ...p.walls } } : {}) };
/** The undo entry ('y' kind) that holds the drawing's guides (View ▸ Toolboxes ▸ Guides). */
const GUIDES_ENTRY = 2;
type DocGuides = import('./editor/guides').CanvasGuides | null;
/** The undo entry ('y' kind) that holds the ChemDraw objects kept with the drawing (Doc.kept). */
const KEPT_ENTRY = 3;
type KeptObject = { xml: string; refs: Record<string, string>; ole?: number };
const copyKept = (k: KeptObject[]): KeptObject[] => k.map((x) => ({ ...x, refs: { ...x.refs } }));

/** The kept ChemDraw objects in data from a file or the clipboard: text and names as text, anything else left out. */
export function soundKept(raw: unknown): KeptObject[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((k): k is KeptObject => !!k && typeof k === 'object' && typeof k.xml === 'string'
    && !!k.refs && typeof k.refs === 'object' && !Array.isArray(k.refs) && Object.values(k.refs as object).every((v) => typeof v === 'string'))
    .map((k) => ({ xml: k.xml, refs: { ...k.refs }, ...(Number.isSafeInteger(k.ole) ? { ole: k.ole } : {}) }));
}
/** keptKey's text for each kept object, worked out once (a big object's XML is not copied again each time it is looked for). */
const keptKeyCache = new WeakMap<KeptObject, string>();
/** What tells a kept ChemDraw object from another, the same after Undo copies it back (CdxmlSource.kept): its XML and references, whole (a hash could take two for one). */
export function keptKey(k: KeptObject): string {
  const cached = keptKeyCache.get(k);
  if (cached !== undefined) return cached;
  const key = `${k.xml}\u0000${JSON.stringify(Object.entries(k.refs).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))}`;
  keptKeyCache.set(k, key);
  return key;
}
const copyGuides = (g: DocGuides): DocGuides => g && { ...g, list: g.list.map((x) => ({ ...x })) };

/**
 * The CDXML file a drawing was opened from. Saving rewrites only what changed and keeps
 * everything else (including objects this program cannot draw yet) exactly as it was.
 */
export interface CdxmlSource {
  text: string;
  /** Entity key (kind + id) → position of its element among all elements of the file. */
  ord: Map<string, number>;
  /** Each entity as it was read, to tell what changed. */
  orig: Map<string, Entity>;
  /** Highest object id used anywhere in the file. */
  maxId: number;
  /** The file's text as read, untouched: each save starts from a copy, which is quicker than reading the text again. */
  xml?: XMLDocument;
  /**
   * The entities exactly as read (the same objects). An edit replaces an entity rather than
   * changing it, so one still here is unchanged, and saving can pass it by without comparing.
   */
  loaded?: WeakSet<Entity>;
  /** The page as read (JSON), to tell whether it has been set since. */
  page?: string;
  /** The document style and background as read (JSON), to tell whether they have been changed since. */
  style?: string;
  /**
   * Which of Doc.kept the file itself holds, by keptKey (one entry for each copy): the others were
   * added since (pasted), and a save in place writes those. (The objects, not a count: Undo puts
   * back an earlier list, and a paste after it can bring the count back to where it was.)
   */
  kept?: string[];
  /**
   * The id of each of `kept`'s elements in the file (null where it has none), so a save in place
   * takes out one that Undo has taken away since. Without it (an older source), none is taken out.
   */
  keptEls?: (string | null)[];
}

/** The id of a kept ChemDraw object's own element, as its XML gives it (null without one). */
export const keptElementId = (xml: string): string | null => /^\s*<[\w:]+[^>]*?\sid="([^"]*)"/.exec(xml)?.[1] ?? null;

/**
 * Atoms changed since a watcher last looked (for work kept per atom outside the renderer, such
 * as the chemistry warnings). `all` means start again from scratch.
 */
export interface AtomWatch { ids: Set<number>; all: boolean }

/** Everything in a drawing, as plain lists (see Doc.contents). */
export interface Contents { atoms: Atom[]; bonds: Bond[]; captions: Caption[]; arrows: Arrow[]; shapes: Shape[]; kept?: KeptObject[] }

/** What a torsional energy chart was called before it was a chart. */
const OLD_TORSION_NAME = 'Torsional energy diagram';

/**
 * A torsional energy chart in a file saved before it was called a chart gets the chart's name in the
 * Layers list. Run once on a drawing just read from a file (readCdxml): never on an edit, so a chart
 * renamed to the old name by hand keeps it.
 */
export function renameOldTorsionCharts(shapes: Iterable<Shape>): void {
  for (const s of shapes) if (s.torsion && s.name === OLD_TORSION_NAME) s.name = 'Torsional energy chart';
}

/** Frame.speciesAtoms with each atom's new number (`to`); one with none is 0, so the others keep their places in the list. */
export const mapSpeciesAtoms = (species: number[][], to: (id: number) => number | undefined): number[][] =>
  species.map((ids) => (Array.isArray(ids) ? ids.map((id) => (id ? to(id) ?? 0 : 0)) : []));

export interface Frame {
  atoms: number[];
  /**
   * An energy diagram's drawn species, in drawing order: the atom made for each atom of the species' stored
   * structure, in that structure's order, 0 for one no longer there; then the other atoms a label of it was drawn
   * out as (Expand Label). The next redraw finds the species by it.
   */
  speciesAtoms?: number[][];
  captions: number[];
  arrows: number[];
  shapes: number[];
  padX: number;
  padY: number;
  fit: boolean;
  /** Everything it held was deleted: opened again it stays empty, not taking in what lies in its box, until Fit Now (Style panel). */
  empty?: boolean;
}

/** What a step took away of structures and highlights (Doc.lastAtomsGone). */
export interface AtomsGone { atoms: Map<number, number>; lit: Map<string, { id: number; bond?: true }>; alone: Map<number, Rect> }

interface UndoEntry {
  label: string;
  before: Map<string, Entity | null>;
  after: Map<string, Entity | null>;
  /** A bulk change (see Doc.bulk), which keeps no undo step. */
  bulk?: boolean;
  /** What the editor had highlighted before and after the step (see Doc.markStep). */
  marks?: { before: unknown; after: unknown };
}

const CELL = 12; // spatial grid cell size in points
/** A search round a point goes through its grid cells one by one up to this many (some 380 points about it). */
const WIDE_SEARCH = 4096;
/**
 * Bonds longer than this are found by a list of their own rather than around their atoms
 * (Doc.bondsNear, Doc.longBonds): a search round a point looks only this far for a bond's atoms.
 */
export const LONG_BOND = 200;

/** Whether a range of grid cells can be gone through one by one: past 2^53 a cell's number plus one is the same number (a file's huge coordinate), so it never ends. */
const cellsCount = (...cells: number[]): boolean => cells.every((c) => Math.abs(c) < 2 ** 50);

function cellKey(cx: number, cy: number): number {
  return cx * 100003 + cy; // cx, cy stay well inside ±1e5 for any real drawing
}

function clone<T>(e: T): T {
  return { ...(e as object) } as T;
}

export class Doc {
  style: DocStyle = { ...ACS_1996 };
  /** Page colour. */
  background = '#ffffff';
  /** The page the drawing is on (File > Page Setup): its size in points, and whether it grows to hold the drawing. Null: no page shown. */
  page: PageSetup | null = null;
  /** Guides drawn over the drawing to line things up by (View > Toolboxes > Guides). Saved with the file, never exported or printed. */
  guides: import('./editor/guides').CanvasGuides | null = null;
  /**
   * Draw only the highlights (a highlight animated on its own in a slide show, or saved to
   * PowerPoint as its own picture behind its structure). Not saved.
   */
  onlyHighlights = false;
  /** Set when the drawing came from a CDXML file. */
  source: CdxmlSource | null = null;
  /**
   * ChemDraw objects this program doesn't show but keeps for writing back (plain bracketed groups,
   * chemical properties): each one's XML, and which of the drawing's things ("a12", "s5") the
   * ids in it named, so a writer can point them at those things again. A structure (fragment) is
   * named by its atoms as "frag:a12,a13" (src/io/kept-refs.ts). One that names nothing, read in a
   * ChemDraw object from PowerPoint, says which object it goes with (`ole`, that object's OleMark id).
   */
  kept: KeptObject[] = [];
  /**
   * R/S and E/Z labels from the chemistry engine (not saved, not undone): the window's drawing has
   * live ones, a copy the ones it was made with, and any other drawing (a slide not showing, a
   * document's figure, a cell's structure) those `offScreenStereo` gives, set where there is an engine.
   */
  get stereo(): StereoInfo | null { return this.ownStereo ?? Doc.offScreenStereo?.(this) ?? null; }
  set stereo(info: StereoInfo | null) { this.ownStereo = info; }
  private ownStereo: StereoInfo | null = null;
  /** It has labels of its own, not the ones `offScreenStereo` gives. */
  get ownsStereo(): boolean { return !!this.ownStereo; }
  /** For a copy whose labels are still to be worked out: what the rules first said of its labels from ChemDraw's file, by 'a' or 'b' and the id (carryStereo). */
  firstLabels: ReadonlyMap<string, string | null> | null = null;
  static offScreenStereo: ((doc: Doc) => StereoInfo) | null = null;
  /** Formatting of placeholder text by kind (from a slide master); null outside slides. */
  textStyles: Partial<Record<Placeholder, TextBase>> | null = null;
  /** Called each time an undoable change is recorded (a slide deck keeps one history across its slides). */
  onCommit: (() => void) | null = null;
  /** Called when amend() adds to the last step instead of making a new one. */
  onAmend: ((keptRedo: boolean) => void) | null = null;
  /** Called when the newest step is taken back as if never made (dropStep), for a listener counting steps. */
  onDrop: (() => void) | null = null;
  /**
   * Called as an undoable change finishes, with what it changed (and how those things were
   * before); changes made here join the same undo step (frames follow what they surround).
   */
  beforeCommit: ((before: ReadonlyMap<string, Entity | null>, label: string) => void) | null = null;
  /** Called after what names atoms the change took away has let go of them (chem/gone-atoms.ts), with the shapes whose frame lists it changed (frames fit what they hold now). */
  afterForget: ((changed: ReadonlySet<number>) => void) | null = null;
  atoms = new Map<number, Atom>();
  bonds = new Map<number, Bond>();
  private sigmaBondCount = 0;
  /** Whether a bond already has the flag for drawing it as single under an orbital. */
  get hasSigmaBonds(): boolean { return this.sigmaBondCount !== 0; }
  captions = new Map<number, Caption>();
  arrows = new Map<number, Arrow>();
  shapes = new Map<number, Shape>();
  /** Bonds at each atom. */
  adj = new Map<number, number[]>();
  /** The multicentre points (Atom.multi) each atom belongs to. */
  centresOf = new Map<number, number[]>();
  /** Incremented on every change; the renderer and analysis use it to know when to redo work. */
  version = 0;
  /**
   * How many times restoreVersion has put `version` back: a memo kept outside the drawing by its
   * version keys on this too, as the same version number can then come round again for a
   * different drawing.
   */
  restores = 0;
  /** `version` with `restores`: what a memo of something worked out from the drawing is kept by, never the same for two different drawings here. */
  get stamp(): string { return `${this.version}/${this.restores}`; }
  /** Changes joined to the last undo step (amend), for Developer ▸ Command Log. */
  amends = 0;
  /** Atoms and bonds changed since the renderer last looked (it caches layout per atom and bond). */
  dirtyAtoms = new Set<number>();
  dirtyBonds = new Set<number>();
  allDirty = true;
  /** Areas that changed since the renderer last looked (old and new places), for repainting only those. */
  dirtyRects: Rect[] = [];
  /** Captions removed, added or changed (old and new versions), whose boxes need repainting. */
  dirtyCaptions: Caption[] = [];

  private nextId = 1;
  private watches: AtomWatch[] = [];
  private grid = new Map<number, number[]>();
  private atomCell = new Map<number, number>();
  private maxBondLen = 0;
  /** Longest bond drawn so far (used to know how far around a point to look). */
  /** Set when the longest bond may have got shorter (an atom moved, a bond went): worked out again when next asked. */
  private bondLenStale = false;
  /**
   * Set when the longest bond may have got shorter during the edit going on. Too long a value
   * only widens searches a little, so a drag doesn't rescan every bond on every move: the
   * rescan waits until the edit is done.
   */
  private bondLenShrunk = false;
  /** The longest bond (for how far around a point to look for bonds that reach it). */
  get maxBondLength(): number {
    if (this.bondLenShrunk && !this.tx) { this.bondLenShrunk = false; this.bondLenStale = true; }
    if (this.bondLenStale) {
      this.bondLenStale = false;
      this.maxBondLen = 0;
      for (const b of this.bonds.values()) this.noteBondLength(b);
    }
    return this.maxBondLen;
  }
  private tx: UndoEntry | null = null;
  /**
   * When each object first came into the drawing (by kind, then id), so an undo or redo that puts
   * back an object deleted keeps the drawing's order (the order files are written in, and text,
   * arrows and structures are drawn in) as it was.
   */
  private born: Partial<Record<Kind, Map<number, number>>> = {};
  private births = 0;
  private undoStack: UndoEntry[] = [];
  /** The text of each caption the last step changed, before it and after it (a slide's animations of single paragraphs follow it). */
  lastTexts(): Map<number, { was: TextRun[]; now: TextRun[] }> {
    const out = new Map<number, { was: TextRun[]; now: TextRun[] }>();
    const step = this.undoStack[this.undoStack.length - 1];
    for (const [key, was] of step?.before ?? []) {
      const now = key[0] === 'c' ? step.after.get(key) : null;
      if (was && now) out.set(Number(key.slice(1)), { was: (was as Caption).runs, now: (now as Caption).runs });
    }
    return out;
  }
  /**
   * The atoms the last step took away while some of their structure stayed, each with the atom to know that
   * structure by from now on (a slide's animations name a structure by one of its atoms): of what the atom held
   * together, the largest part left, by its lowest id. `lit`: the same for a highlight, which is known by one of its
   * highlighted atoms (`a` and the id) or, without any, bonds (`b` and the id), by the lowest of those left of it.
   * `alone`: the box round the atoms of each structure taken away whole, by each of its atoms (but one that is an object or a piece of its own).
   */
  lastAtomsGone(): AtomsGone {
    const out = new Map<number, number>(), lit = new Map<string, { id: number; bond?: true }>(), alone = new Map<number, Rect>();
    const step = this.undoStack[this.undoStack.length - 1];
    const gone = new Map<number, number[]>(), bonds = new Map<number, Bond>();
    for (const [key, was] of step?.before ?? []) {
      const id = Number(key.slice(1));
      if (key[0] === 'a' && was && !this.atoms.has(id)) gone.set(id, []);
      if (key[0] === 'b' && was && !this.bonds.has(id)) bonds.set(id, was as Bond);
    }
    if (!gone.size) { this.litGone(step, gone, bonds, lit); return { atoms: out, lit, alone }; }
    for (const id of gone.keys()) {
      // (a point in the middle of a ring holds the ring's atoms as a bond would)
      for (const n of (step.before.get(`a${id}`) as Atom).multi ?? []) { gone.get(id)!.push(n); gone.get(n)?.push(id); }
    }
    for (const [key, was] of step.before) {
      if (key[0] !== 'b' || !was) continue;
      const { a1, a2 } = was as Bond;
      gone.get(a1)?.push(a2);
      gone.get(a2)?.push(a1);
    }
    this.litGone(step, gone, bonds, lit);
    // (each part left with its size and lowest id, looked through once however many hydrogens it lost)
    const parts = new Map<number, { low: number; size: number }>();
    const partAt = (id: number): { low: number; size: number } => {
      const had = parts.get(id);
      if (had) return had;
      const f = this.fragmentOf(id), part = { low: id, size: f.size };
      for (const x of f) { parts.set(x, part); if (x < part.low) part.low = x; }
      return part;
    };
    const seen = new Set<number>();
    for (const start of gone.keys()) {
      if (seen.has(start)) continue;
      seen.add(start);
      const lost = [start], left = new Set<number>();
      // bounded: each atom taken away is put in the list once
      for (let k = 0; k < lost.length; k++) for (const n of gone.get(lost[k])!) {
        if (!gone.has(n)) { if (this.atoms.has(n)) left.add(n); } else if (!seen.has(n)) { seen.add(n); lost.push(n); }
      }
      let best: { low: number; size: number } | null = null;
      for (const id of left) { const p = partAt(id); if (!best || p.size > best.size || (p.size === best.size && p.low < best.low)) best = p; }
      if (best) { for (const id of lost) out.set(id, best.low); continue; }
      if (lost.some((id) => { const a = step.before.get(`a${id}`) as Atom; return a.piece !== undefined || (a.ole && !a.ole.plain); })) continue;
      const box = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
      for (const id of lost) {
        const { x, y } = step.before.get(`a${id}`) as Atom;
        box.x1 = Math.min(box.x1, x); box.y1 = Math.min(box.y1, y); box.x2 = Math.max(box.x2, x); box.y2 = Math.max(box.y2, y);
        alone.set(id, box);
      }
    }
    return { atoms: out, lit, alone };
  }
  /** What is left of each highlight the step took atoms or bonds from (lastAtomsGone): highlighted atoms and bonds of one color and look that meet are one, atoms beside each other too. */
  private litGone(step: UndoEntry | undefined, gone: ReadonlyMap<number, readonly number[]>, bonds: ReadonlyMap<number, Bond>, lit: Map<string, { id: number; bond?: true }>): void {
    const look = (x: { highlight?: string; hl?: object } | undefined) => (x?.highlight ? x.highlight + JSON.stringify(x.hl ?? {}) : null);
    // (each atom's highlighted bonds by their look: those taken away, and the lowest id of those left)
    const at = new Map<number, Map<string, number[]>>(), left = new Map<number, Map<string, number>>();
    for (const [id, b] of bonds) {
      const mark = look(b);
      if (mark) for (const end of [b.a1, b.a2]) { let l = at.get(end); if (!l) at.set(end, (l = new Map())); const same = l.get(mark); if (same) same.push(id); else l.set(mark, [id]); }
    }
    const leftAt = (end: number): Map<string, number> => {
      let l = left.get(end);
      if (!l) {
        left.set(end, (l = new Map()));
        for (const n of this.adj.get(end) ?? []) { const mark = look(this.bonds.get(n)); if (mark && n < (l.get(mark) ?? Infinity)) l.set(mark, n); }
      }
      return l;
    };
    const atomWas = (id: number) => (gone.has(id) ? (step!.before.get(`a${id}`) as Atom) : this.atoms.get(id));
    const seen = new Set<string>();
    for (const start of [...[...gone.keys()].map((id) => `a${id}`), ...[...bonds.keys()].map((id) => `b${id}`)]) {
      const id = Number(start.slice(1)), mark = look(start[0] === 'a' ? atomWas(id) : bonds.get(id));
      if (!mark || seen.has(start)) continue;
      seen.add(start);
      const lost = [start], ends = new Set<number>();
      let atom = Infinity, bond = Infinity;
      // bounded: each atom and bond taken away is put in the list once
      for (let k = 0; k < lost.length; k++) {
        const of = Number(lost[k].slice(1)), b = lost[k][0] === 'b' ? bonds.get(of)! : null;
        // (a highlighted atom taken away: the ones it was bonded to, when they have its look)
        for (const end of b ? [b.a1, b.a2] : [of, ...gone.get(of)!.filter((n) => look(atomWas(n)) === mark)]) {
          if (ends.has(end)) continue;
          ends.add(end);
          if (look(atomWas(end)) === mark) {
            if (!gone.has(end)) atom = Math.min(atom, end); else if (!seen.has(`a${end}`)) { seen.add(`a${end}`); lost.push(`a${end}`); }
          }
          for (const n of at.get(end)?.get(mark) ?? []) if (!seen.has(`b${n}`)) { seen.add(`b${n}`); lost.push(`b${n}`); }
          bond = Math.min(bond, leftAt(end).get(mark) ?? Infinity);
        }
      }
      // (of the same kind if there is one, or the other)
      for (const key of lost) {
        const asBond = key[0] === 'b' ? bond < Infinity : atom === Infinity;
        if (asBond ? bond < Infinity : atom < Infinity) lit.set(key, asBond ? { id: bond, bond: true } : { id: atom });
      }
    }
  }
  /** The last step on the undo list (to amend later only that step: Doc.amend's onto). */
  lastStep(): object | undefined { return this.undoStack[this.undoStack.length - 1]; }
  private redoStack: UndoEntry[] = [];

  /** Start collecting the ids of atoms that change (an atom's bonds changing counts too). */
  watchAtoms(): AtomWatch {
    const w: AtomWatch = { ids: new Set(), all: true };
    this.watches.push(w);
    return w;
  }

  private noteAtom(id: number): void {
    for (const w of this.watches) if (!w.all) w.ids.add(id);
  }

  newId(): number {
    return this.nextId++;
  }

  /** The id the next new object will get (objects made after this have this id or higher). */
  get idMark(): number {
    return this.nextId;
  }

  /** Make sure new ids are above `id` (ids used by a file for things not in the model). */
  reserveIds(id: number): void {
    if (id >= this.nextId) this.nextId = id + 1;
  }

  // ---------------------------------------------------------------- transactions

  /** Whether a step is being made (between `begin` and `commit`, such as during a drag). */
  get editing(): boolean { return this.tx !== null; }
  /** Whether a change is being made that keeps no undo step, and is not tidied as it ends (`bulk`). */
  get inBulk(): boolean { return !!this.tx?.bulk; }

  /** Whether an atom ('a') or a shape ('s') was added in the edit under way (a paste being put down), or in the step it joins (amend), not there before it. */
  addedNow(kind: 'a' | 's', id: number): boolean { return !!this.tx && (this.tx.before.get(kind + id) === null || this.joins?.before.get(kind + id) === null); }
  /** The things the step under way has changed, as they were before it, by key (null for one it added). */
  get stepBefore(): ReadonlyMap<string, unknown> { return this.tx?.before ?? new Map(); }
  /** The step an amend under way joins. */
  private joins: UndoEntry | undefined;

  begin(label: string): void {
    if (this.tx) return; // nested: fold into the outer transaction
    this.tx = { label, before: new Map(), after: new Map() };
  }

  commit(): void {
    const tx = this.tx;
    if (!tx) return;
    // (the tidying below that throws still ends the step, as amend does, and keeps what it changed
    // undoable: the drawing is never left inside a step nothing will finish)
    try {
      this.dropLoneCentres(tx.before);
      // arrow ends, lone pairs and charges stuck to atoms that moved go with them
      // a label between two bonds whose bonds changed sides is shown turned round (before what is stuck to it follows)
      if (tx.before.size) keepLabelEnds(this, tx.before);
      // (and one left with a bond at one end only is drawn out, where its text would say another molecule)
      if (tx.before.size) drawOutCutLabels(this, tx.before);
      if (tx.before.size) followPins(this, tx.before);
      if (tx.before.size && this.beforeCommit) this.beforeCommit(new Map(tx.before), tx.label);
      // what still names an atom the change took away (a frame, a label, a reaction step) lets go of it
      if (tx.before.size) { const changed = forgetGoneAtoms(this, tx.before); if (changed.size && this.afterForget) this.afterForget(changed); }
    } finally {
      this.tx = null;
      this.record(tx);
    }
  }

  /** Keep a finished step `tx` for Undo (commit). */
  private record(tx: UndoEntry): void {
    if (tx.before.size === 0) return;
    for (const key of tx.before.keys()) tx.after.set(key, this.snapshot(key));
    // a command that touched things but changed none of them (Remove Highlight with none) makes
    // no step, so Undo never seems to do nothing (stops at the first difference: usually the first)
    if (unchanged(tx)) return;
    this.undoStack.push(tx);
    if (this.undoStack.length > 500) this.undoStack.shift();
    this.redoStack.length = 0;
    this.onCommit?.();
  }

  /**
   * Multicentre points left with no bond (the bond to the metal erased, or the metal) go too,
   * at the end of the step, so a step that moves their bonds elsewhere keeps them.
   */
  private dropLoneCentres(before: ReadonlyMap<string, Entity | null>): void {
    const ends = new Set<number>();
    for (const [key, was] of before) {
      if (key[0] !== 'b') continue;
      const now = this.bonds.get(Number(key.slice(1)));
      for (const b of [was as Bond | null, now]) if (b) { ends.add(b.a1); ends.add(b.a2); }
    }
    for (const id of ends) if (this.atoms.get(id)?.multi && !this.degree(id)) this.removeAtom(id);
  }

  /**
   * Put the change counter back to `version`, once the drawing itself is back as it was then (a
   * step made only to write the file, and given up). Nothing that worked out something from the
   * drawing in between may keep it.
   */
  restoreVersion(version: number): void {
    this.version = version;
    this.restores++;
    this.boundsMemo = null;
    this.nhMemo = null;
    this.haptoMemo = null;
    this.longMemo = null;
    this.chartMemo = null;
    forgetAromaticRings(this);
  }

  /** Give up the step being made: what it changed goes back as it was, with nothing to undo or redo. */
  abandon(): void {
    const tx = this.tx;
    if (!tx) return;
    this.tx = null;
    if (tx.before.size) this.apply(tx.before);
  }

  /** Run `fn` inside one undoable step. */
  edit<T>(label: string, fn: () => T): T {
    const outer = this.tx !== null;
    this.begin(label);
    try {
      return fn();
    } finally {
      if (!outer) this.commit();
    }
  }

  /**
   * Changes worked out after the last step finished (a caption's masses, from the chemistry
   * engine): they join that step, so one undo takes back both. With nothing to join, they make
   * a step of their own.
   * `derived`: text worked out from the drawing (a caption's masses), never a change of the
   * person's: what was undone can still be redone, and with no step to join it makes none.
   */
  amend(label: string, fn: () => void, onto?: object, derived = false): void {
    if (this.tx) { fn(); return; }
    // (onto: the step this belongs to; another on top of it, or it undone, and this is a step of its own;
    // coordinators #932, from #916)
    const top = this.undoStack[this.undoStack.length - 1];
    const last = onto === undefined || top === onto ? top : undefined;
    this.begin(label);
    const tx = this.tx!;
    this.joins = last;
    try {
      fn();
      // a label between two bonds whose bonds changed sides is shown turned round (before what is stuck to it follows)
      if (tx.before.size) keepLabelEnds(this, tx.before);
      // (and one left with a bond at one end only is drawn out, where its text would say another molecule)
      if (tx.before.size) drawOutCutLabels(this, tx.before);
      if (tx.before.size) followPins(this, tx.before);
      if (tx.before.size && this.beforeCommit) this.beforeCommit(new Map(tx.before), tx.label);
      if (tx.before.size) { const changed = forgetGoneAtoms(this, tx.before); if (changed.size && this.afterForget) this.afterForget(changed); }
    } finally {
      this.tx = null;
      this.joins = undefined;
    }
    if (!tx.before.size) return;
    // a change made after an undo: what was undone can't be redone over it any more (as commit does)
    if (derived) {
      // (the next step to redo that changes the same things starts from them as they are now, so
      // undoing it again brings back this text, not the one before it)
      for (const key of tx.before.keys()) {
        for (let i = this.redoStack.length - 1; i >= 0; i--) if (this.redoStack[i].before.has(key)) { this.redoStack[i].before.set(key, this.snapshot(key)); break; }
      }
    } else this.redoStack.length = 0;
    if (!last && !derived) {
      for (const key of tx.before.keys()) tx.after.set(key, this.snapshot(key));
      this.undoStack.push(tx);
      this.onCommit?.();
    } else {
      if (last) for (const [key, was] of tx.before) {
        if (!last.before.has(key)) last.before.set(key, was);
        last.after.set(key, this.snapshot(key));
      }
      // no new step: a listener counting steps (Slides' undo across slides) must not count one
      this.amends++;
      this.onAmend?.(derived);
    }
  }

  /**
   * Take back `step`, the newest step, as if it had never been made, with nothing to redo (a text
   * box Add Caption made, left empty). False, with nothing changed, when it is not the newest.
   */
  dropStep(step: object | undefined): boolean {
    if (this.tx || !step || this.topStep !== step) return false;
    const e = this.undoStack.pop()!;
    this.apply(e.before);
    this.onDrop?.();
    return true;
  }

  /** The things the last undo or redo put back (keys such as "a12"), for selecting them. */
  lastApplied: string[] = [];
  /** The mark (see markStep) on the side of the step the last undo or redo went back to. */
  lastMark: unknown = undefined;

  /** The newest undo step, as a token: compare it before and after an edit to see if one was made. */
  get topStep(): object | undefined { return this.undoStack[this.undoStack.length - 1]; }
  /** The things the newest step put in (its keys, 'c5'), not those it only changed. */
  lastMade(): string[] {
    const e = this.undoStack[this.undoStack.length - 1];
    return e ? [...e.before].filter(([k, was]) => !was && !!e.after.get(k)).map(([k]) => k) : [];
  }

  /**
   * Note what the editor had highlighted before and after the newest step, so an undo or redo
   * of it can put the highlight back (keyboard building carries on where it was).
   */
  markStep(before: unknown, after: unknown): void {
    const top = this.undoStack[this.undoStack.length - 1];
    if (top && !this.tx) top.marks = { before, after };
  }

  /** A step is still being made (a drag): Undo and Redo wait for it. */
  get inStep(): boolean { return !!this.tx; }
  canUndo(): boolean { return this.undoStack.length > 0; }
  canRedo(): boolean { return this.redoStack.length > 0; }
  /** Does a step that can be redone change any of these things (keys such as "a12")? */
  redoHolds(keys: readonly string[]): boolean {
    return this.redoStack.some((e) => keys.some((k) => e.before.has(k) || e.after.has(k)));
  }
  /**
   * Keep the steps that can be redone while a change is only tried out: what this gives puts them back once the change
   * has been undone again (not when anything else was done meanwhile).
   */
  keepRedo(): () => void {
    const kept = [...this.redoStack], top = this.topStep;
    return () => { if (this.topStep === top) this.redoStack = kept; };
  }
  /** The name of the step Undo (or Redo) would take back, such as "Add Ring" ('' with none). */
  get undoLabel(): string { return this.undoStack[this.undoStack.length - 1]?.label ?? ''; }
  get redoLabel(): string { return this.redoStack[this.redoStack.length - 1]?.label ?? ''; }
  /** Developer ▸ Command Log: the names of the undo steps, newest first, and of the redo steps. */
  undoLabels(): string[] { return this.undoStack.map((e) => e.label ?? '').reverse(); }
  redoLabels(): string[] { return this.redoStack.map((e) => e.label ?? '').reverse(); }
  /** How many undo steps were made since `token` (topStep then) was the newest; -1 when it has gone (undone). */
  stepsSince(token: object | undefined): number {
    if (this.undoStack[this.undoStack.length - 1] === token) return 0;
    for (let i = this.undoStack.length - 1; i >= 0; i--) if (this.undoStack[i] === token) return this.undoStack.length - 1 - i;
    return token === undefined ? this.undoStack.length : -1;
  }

  undo(): boolean {
    // not while a step is still being made (a drag): it would be undone half-way and lost
    if (this.tx) return false;
    const e = this.undoStack.pop();
    if (!e) return false;
    this.apply(e.before);
    this.lastApplied = [...e.before.keys()];
    this.lastMark = e.marks?.before;
    this.redoStack.push(e);
    return true;
  }

  redo(): boolean {
    if (this.tx) return false;
    const e = this.redoStack.pop();
    if (!e) return false;
    this.apply(e.after);
    this.lastApplied = [...e.after.keys()];
    this.lastMark = e.marks?.after;
    this.undoStack.push(e);
    return true;
  }

  private apply(states: Map<string, Entity | null>): void {
    // Bonds removed first and atoms restored first, so adjacency stays consistent.
    const keys = [...states.keys()].sort((a, b) => order(a) - order(b));
    const back = new Set<Kind>();
    for (const key of keys) {
      const kind = key[0] as Kind;
      const id = Number(key.slice(1));
      const st = states.get(key) ?? null;
      if (st && kind !== 'y' && !this.mapOf(kind).has(id)) back.add(kind);
      this.rawSet(kind, id, st ? clone(st) : null);
    }
    // objects put back go back to their places in the drawing's order (not to its end)
    for (const kind of back) {
      const m = this.mapOf(kind), born = this.born[kind];
      if (!born) continue;
      const all = [...m.entries()];
      const at = (id: number) => born.get(id) ?? Infinity;
      all.sort((p, q) => at(p[0]) - at(q[0]));
      m.clear();
      for (const [id, e] of all) m.set(id, e);
    }
    this.version++;
    function order(k: string): number {
      // atoms before bonds when restoring
      return k[0] === 'y' ? -1 : k[0] === 'a' ? 0 : k[0] === 'b' ? 1 : 2;
    }
  }

  private snapshot(key: string): Entity | null {
    const kind = key[0] as Kind;
    const id = Number(key.slice(1));
    if (kind === 'y') return (id === PAGE_ENTRY ? { page: copyPage(this.page) } : id === GUIDES_ENTRY ? { guides: copyGuides(this.guides) } : id === KEPT_ENTRY ? { kept: copyKept(this.kept) } : clone(this.style)) as unknown as Entity;
    const e = this.mapOf(kind).get(id);
    return e ? clone(e) : null;
  }

  private touch(kind: Kind, id: number): void {
    if (!this.tx) throw new Error('Document changes must happen inside an edit');
    // a bulk change is never undone: nothing to remember (a big file opens faster)
    if (this.tx.bulk) { this.version++; return; }
    const key = kind + id;
    if (!this.tx.before.has(key)) this.tx.before.set(key, this.snapshot(key));
    this.version++;
  }

  /** Add ChemDraw objects to keep with the drawing (a paste's), as part of the edit going on, so Undo takes them back with it. */
  addKept(items: KeptObject[]): void {
    if (!items.length) return;
    this.touch('y', KEPT_ENTRY);
    this.kept = [...this.kept, ...copyKept(items)];
  }

  /** Change the drawing style (bond length, line widths, fonts), as part of the edit going on. */
  setStyle(st: DocStyle): void {
    this.touch('y', 0);
    this.style = { ...st };
    this.allDirty = true;
  }

  /** Change the page (File ▸ Page Setup, a page edge fixed or freed), as part of the edit going on. */
  setPage(p: PageSetup | null): void {
    this.touch('y', PAGE_ENTRY);
    this.page = copyPage(p);
    this.allDirty = true;
  }

  /**
   * Change the drawing's guides (add, move, clear, their ticks, snapping and look), as part of the
   * edit going on, so each change to them is one step of Undo.
   */
  setGuides(g: DocGuides): void {
    this.touch('y', GUIDES_ENTRY);
    this.guides = copyGuides(g);
  }

  private mapOf(kind: Kind): Map<number, Entity> {
    switch (kind) {
      case 'y': return new Map();
      case 'a': return this.atoms as Map<number, Entity>;
      case 'b': return this.bonds as Map<number, Entity>;
      case 'c': return this.captions as Map<number, Entity>;
      case 'r': return this.arrows as Map<number, Entity>;
      case 's': return this.shapes as Map<number, Entity>;
    }
  }

  /** Low-level set used by undo/redo and the public mutators; keeps indexes in sync. */
  private markDirty(kind: Kind, e: Entity | undefined | null): void {
    if (!e) return;
    const pt = (x: number, y: number) => this.dirtyRects.push({ x1: x, y1: y, x2: x, y2: y });
    // a bond's whole length, so the tiles along a long one are drawn again however short the longest bond is now
    const span = (p: Vec, q: Vec) => this.dirtyRects.push({ x1: Math.min(p.x, q.x), y1: Math.min(p.y, q.y), x2: Math.max(p.x, q.x), y2: Math.max(p.y, q.y) });
    if (kind === 'a') {
      const a = e as Atom;
      pt(a.x, a.y);
      for (const bid of this.adj.get(a.id) ?? []) {
        const b = this.bonds.get(bid), q = b && this.atoms.get(b.a1 === a.id ? b.a2 : b.a1);
        if (q) span(a, q);
        // a hapto bond may be drawn to each of its point's atoms
        for (const m of q?.multi ?? []) { const r = this.atoms.get(m); if (r) span(a, r); }
      }
      // and the bonds to a multicentre point this atom is part of
      for (const c of this.centresOf.get(a.id) ?? []) for (const bid of this.adj.get(c) ?? []) {
        const b = this.bonds.get(bid), q = b && this.atoms.get(b.a1 === c ? b.a2 : b.a1);
        if (q) span(a, q);
      }
    } else if (kind === 'b') {
      const b = e as Bond;
      const p = this.atoms.get(b.a1), q = this.atoms.get(b.a2);
      if (p && q) span(p, q);
      else if (p) pt(p.x, p.y);
      else if (q) pt(q.x, q.y);
      for (const [x, y] of [[p, q], [q, p]]) for (const m of x?.multi ?? []) { const r = this.atoms.get(m); if (r && y) span(y, r); }
    } else if (kind === 'c') this.dirtyCaptions.push(e as Caption);
    else if (kind === 'r') {
      const r = e as Arrow;
      // (an elbow leaves each end by its stub before it bends, whichever way its shape is turned)
      const pad = r.sweep || r.bez ? Math.hypot(r.head.x - r.tail.x, r.head.y - r.tail.y) * (r.bez ? 1.5 : 1) : r.headWidth + 2 + (r.elbow ? ELBOW_STUB : 0);
      this.dirtyRects.push({ x1: Math.min(r.tail.x, r.head.x) - pad, y1: Math.min(r.tail.y, r.head.y) - pad, x2: Math.max(r.tail.x, r.head.x) + pad, y2: Math.max(r.tail.y, r.head.y) + pad });
      // an arc bent far round (past about 250°) reaches further from its chord than that: its own points too
      if (r.sweep || r.bez) {
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        for (const q of arrowPoints(r, 24)) { x1 = Math.min(x1, q.x); y1 = Math.min(y1, q.y); x2 = Math.max(x2, q.x); y2 = Math.max(y2, q.y); }
        const m = (r.headWidth || 0) + (r.lineWidth ?? 1) + 4;
        if (x1 <= x2) this.dirtyRects.push({ x1: x1 - m, y1: y1 - m, x2: x2 + m, y2: y2 + m });
      }
    } else {
      // its glow, shadow and reflection reach past its box (and a turned shape's corners stick out):
      // all it paints, as the renderer finds what to draw in a tile (paintedBox)
      const b = paintedBox(e as Shape, this.style.lineWidth);
      this.dirtyRects.push({ x1: b.x1 - 4, y1: b.y1 - 4, x2: b.x2 + 4, y2: b.y2 + 4 });
    }
  }

  private rawSet(kind: Kind, id: number, e: Entity | null): void {
    if (kind === 'y') {
      // (guides are drawn over the drawing: nothing under them needs drawing again)
      if (e && id === GUIDES_ENTRY) { this.guides = copyGuides((e as unknown as { guides: DocGuides }).guides); return; }
      // (kept objects aren't drawn)
      if (e && id === KEPT_ENTRY) { this.kept = copyKept((e as unknown as { kept: KeptObject[] }).kept); return; }
      if (e && id === PAGE_ENTRY) this.page = copyPage((e as unknown as { page: PageSetup | null }).page);
      else if (e) this.style = { ...(e as unknown as DocStyle) };
      this.allDirty = true;
      return;
    }
    if (!this.allDirty) {
      this.markDirty(kind, this.mapOf(kind).get(id));
      this.markDirty(kind, e);
    }
    if (kind === 'a') {
      this.dirtyAtoms.add(id);
      this.noteAtom(id);
      const was = this.atoms.get(id);
      // a moved or removed atom shortens the longest bond only if one of its bonds was that long
      if (was && !this.bondLenStale && !this.bondLenShrunk && (!e || (e as Atom).x !== was.x || (e as Atom).y !== was.y)) {
        for (const bid of this.adj.get(id) ?? []) {
          const bd = this.bonds.get(bid), other = bd && this.atoms.get(bd.a1 === id ? bd.a2 : bd.a1);
          if (other && Math.hypot(other.x - was.x, other.y - was.y) >= this.maxBondLen - 1e-6) { this.bondLenShrunk = true; break; }
        }
      }
      if (was?.multi) this.unlinkCentre(was);
      // (a multicentre point's atoms are drawn by how it is: a ring bonded to a metal is drawn delocalized)
      for (const m of [...(was?.multi ?? []), ...((e as Atom | null)?.multi ?? [])]) this.dirtyAtoms.add(m);
      if (e) {
        this.atoms.set(id, e as Atom);
        if (!this.adj.has(id)) this.adj.set(id, []);
        this.indexAtom(e as Atom);
        if ((e as Atom).multi) this.linkCentre(e as Atom);
        // (an undo or redo that moves an atom back can make one of its bonds the longest)
        if (was && ((e as Atom).x !== was.x || (e as Atom).y !== was.y)) {
          for (const bid of this.adj.get(id) ?? []) { const bd = this.bonds.get(bid); if (bd) this.noteBondLength(bd); }
        }
      } else {
        this.atoms.delete(id);
        this.unindexAtom(id);
        this.adj.delete(id);
      }
    } else if (kind === 'b') {
      this.dirtyBonds.add(id);
      const old = this.bonds.get(id), to = e as Bond | null | undefined;
      // (one that keeps its two atoms, either way round, keeps its place in their lists: a loop over an atom's bonds that changes them would pass over every other one)
      const stays = !!old && !!to && ((old.a1 === to.a1 && old.a2 === to.a2) || (old.a1 === to.a2 && old.a2 === to.a1));
      if (old) {
        if (old.sigma) this.sigmaBondCount--;
        this.bondLenShrunk = true;
        if (!stays) { this.detach(old.a1, id); this.detach(old.a2, id); }
        this.dirtyAtoms.add(old.a1);
        this.dirtyAtoms.add(old.a2);
        this.noteAtom(old.a1);
        this.noteAtom(old.a2);
      }
      if (e) {
        const b = e as Bond;
        if (b.sigma) this.sigmaBondCount++;
        this.dirtyAtoms.add(b.a1);
        this.dirtyAtoms.add(b.a2);
        this.noteAtom(b.a1);
        this.noteAtom(b.a2);
        this.bonds.set(id, b);
        if (!stays) { this.attach(b.a1, id); this.attach(b.a2, id); }
        this.noteBondLength(b);
      } else {
        this.bonds.delete(id);
      }
    } else {
      const m = this.mapOf(kind);
      // (a charge is written beside the lobes on its atom: chem/lobe-room.ts)
      if (kind === 's' && !this.allDirty) for (const s of [m.get(id), e] as (Shape | null | undefined)[]) {
        if (!s?.orb || s.pin?.on !== 'atom' || s.orb.pi?.mark) continue;
        // (or those of other atoms, which can reach over it)
        const reach = Math.hypot(s.x2 - s.x1, s.y2 - s.y1) / 2 + 4 * this.style.labelSize;
        for (const at of this.atomsNear({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }, reach)) if (at.charge || at.label) this.dirtyAtoms.add(at.id);
      }
      if (e) m.set(id, e);
      else m.delete(id);
    }
    if (e) {
      const born = (this.born[kind] ??= new Map());
      if (!born.has(id)) born.set(id, ++this.births);
    }
    if (id >= this.nextId) this.nextId = id + 1;
  }

  private linkCentre(c: Atom): void {
    for (const m of new Set([...c.multi!, ...(c.ringOf ?? [])])) {
      const l = this.centresOf.get(m);
      if (!l) this.centresOf.set(m, [c.id]);
      else if (!l.includes(c.id)) l.push(c.id);
    }
  }

  private unlinkCentre(c: Atom): void {
    for (const m of new Set([...c.multi!, ...(c.ringOf ?? [])])) {
      const l = this.centresOf.get(m);
      if (!l) continue;
      const i = l.indexOf(c.id);
      if (i >= 0) l.splice(i, 1);
      if (!l.length) this.centresOf.delete(m);
    }
  }

  /** The middle of a multicentre point's atoms, where it sits (null when none of them are left). */
  centreOf(c: Pick<Atom, 'multi' | 'ringOf'>): Vec | null {
    let x = 0, y = 0, n = 0;
    // a variable attachment sits in the middle of its ring
    const ring = c.ringOf?.filter((id) => this.atoms.has(id));
    for (const id of ring && ring.length > 2 ? ring : c.multi ?? []) { const a = this.atoms.get(id); if (a) { x += a.x; y += a.y; n++; } }
    return n ? { x: x / n, y: y / n } : null;
  }

  private attach(atomId: number, bondId: number): void {
    let l = this.adj.get(atomId);
    if (!l) { l = []; this.adj.set(atomId, l); }
    if (!l.includes(bondId)) l.push(bondId);
  }

  private detach(atomId: number, bondId: number): void {
    const l = this.adj.get(atomId);
    if (!l) return;
    const i = l.indexOf(bondId);
    if (i >= 0) l.splice(i, 1);
  }

  // ---------------------------------------------------------------- spatial index

  private indexAtom(a: Atom): void {
    const key = cellKey(Math.floor(a.x / CELL), Math.floor(a.y / CELL));
    const old = this.atomCell.get(a.id);
    if (old === key) return;
    if (old !== undefined) this.removeFromCell(old, a.id);
    let l = this.grid.get(key);
    if (!l) { l = []; this.grid.set(key, l); }
    l.push(a.id);
    this.atomCell.set(a.id, key);
  }

  private unindexAtom(id: number): void {
    const old = this.atomCell.get(id);
    if (old !== undefined) this.removeFromCell(old, id);
    this.atomCell.delete(id);
  }

  private removeFromCell(key: number, id: number): void {
    const l = this.grid.get(key);
    if (!l) return;
    const i = l.indexOf(id);
    if (i >= 0) { l[i] = l[l.length - 1]; l.pop(); }
    if (l.length === 0) this.grid.delete(key);
  }

  private noteBondLength(b: Bond): void {
    const p = this.atoms.get(b.a1), q = this.atoms.get(b.a2);
    if (!p || !q) return;
    const l = Math.hypot(p.x - q.x, p.y - q.y);
    if (l > this.maxBondLen) this.maxBondLen = l;
  }

  /** Atoms within `r` points of p. */
  atomsNear(p: Vec, r: number): Atom[] {
    const out: Atom[] = [];
    const c0x = Math.floor((p.x - r) / CELL), c1x = Math.floor((p.x + r) / CELL);
    const c0y = Math.floor((p.y - r) / CELL), c1y = Math.floor((p.y + r) / CELL);
    const r2 = r * r;
    // (a wide search, round a very long bond, has far more cells than there are atoms: those are gone through instead)
    const cells = (c1x - c0x + 1) * (c1y - c0y + 1);
    if (!cellsCount(c0x, c1x, c0y, c1y) || (cells > WIDE_SEARCH && cells > this.grid.size * 2)) {
      for (const a of this.atoms.values()) if ((a.x - p.x) ** 2 + (a.y - p.y) ** 2 <= r2) out.push(a);
      return out;
    }
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cy = c0y; cy <= c1y; cy++) {
        const l = this.grid.get(cellKey(cx, cy));
        if (!l) continue;
        for (const id of l) {
          const a = this.atoms.get(id)!;
          const dx = a.x - p.x, dy = a.y - p.y;
          if (dx * dx + dy * dy <= r2) out.push(a);
        }
      }
    }
    return out;
  }

  /** Atoms inside a rectangle. */
  atomsIn(r: Rect): Atom[] {
    const out: Atom[] = [];
    const c0x = Math.floor(r.x1 / CELL), c1x = Math.floor(r.x2 / CELL);
    const c0y = Math.floor(r.y1 / CELL), c1y = Math.floor(r.y2 / CELL);
    if ((c1x - c0x + 1) * (c1y - c0y + 1) > this.grid.size * 2 || !cellsCount(c0x, c1x, c0y, c1y)) {
      for (const a of this.atoms.values()) if (a.x >= r.x1 && a.x <= r.x2 && a.y >= r.y1 && a.y <= r.y2) out.push(a);
      return out;
    }
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cy = c0y; cy <= c1y; cy++) {
        const l = this.grid.get(cellKey(cx, cy));
        if (!l) continue;
        for (const id of l) {
          const a = this.atoms.get(id)!;
          if (a.x >= r.x1 && a.x <= r.x2 && a.y >= r.y1 && a.y <= r.y2) out.push(a);
        }
      }
    }
    return out;
  }

  /** Bonds that could lie within `r` of p (candidates; caller checks distance). */
  bondsNear(p: Vec, r: number): Bond[] {
    const longest = this.maxBondLength;
    const reach = Math.min(longest, LONG_BOND) / 2 + r;
    const seen = new Set<number>();
    const out: Bond[] = [];
    for (const a of this.atomsNear(p, reach)) {
      for (const bid of this.adj.get(a.id) ?? []) {
        if (seen.has(bid)) continue;
        seen.add(bid);
        out.push(this.bonds.get(bid)!);
      }
    }
    // the middle of a bond longer than the search reaches is far from both its atoms: such bonds
    // (few, and only in drawings that have one) are kept in a list of their own, checked by their box
    if (longest > LONG_BOND) {
      for (const b of this.longBonds()) {
        if (seen.has(b.id)) continue;
        const u = this.atoms.get(b.a1)!, v = this.atoms.get(b.a2)!;
        if (p.x < Math.min(u.x, v.x) - r || p.x > Math.max(u.x, v.x) + r || p.y < Math.min(u.y, v.y) - r || p.y > Math.max(u.y, v.y) + r) continue;
        seen.add(b.id);
        out.push(b);
      }
    }
    return out;
  }

  private chartMemo: { version: number; ids: Set<number> } | null = null;
  /**
   * The arrows that are part of a chart or diagram drawn in a frame (an energy diagram's, a
   * torsional energy chart's, a TLC plate's, a Newman projection's, a SmartArt diagram's), found
   * again only when the drawing has changed: a scheme asks for each of its arrows (chartArrow).
   */
  chartArrowIds(): ReadonlySet<number> {
    if (this.chartMemo?.version === this.version) return this.chartMemo.ids;
    const ids = new Set<number>();
    for (const s of this.shapes.values()) if (isChartFrame(s)) for (const a of s.frame!.arrows) ids.add(a);
    this.chartMemo = { version: this.version, ids };
    return ids;
  }

  private longMemo: { version: number; bonds: Bond[] } | null = null;
  /**
   * Bonds longer than LONG_BOND (worked out again only when the drawing has changed): a search that
   * looks round a point for bonds' atoms only as far as LONG_BOND checks these too.
   */
  longBonds(): readonly Bond[] {
    if (this.longMemo?.version === this.version) return this.longMemo.bonds;
    const bonds: Bond[] = [];
    for (const b of this.bonds.values()) {
      const u = this.atoms.get(b.a1), v = this.atoms.get(b.a2);
      if (u && v && Math.hypot(u.x - v.x, u.y - v.y) > LONG_BOND) bonds.push(b);
    }
    this.longMemo = { version: this.version, bonds };
    return bonds;
  }

  // ---------------------------------------------------------------- mutators

  addAtom(x: number, y: number, z = 6, extra: Partial<Atom> = {}): Atom {
    const id = extra.id ?? this.newId();
    this.touch('a', id);
    const a: Atom = { id, x, y, z, label: null, charge: 0, isotope: 0, just: 'auto', ...extra };
    this.rawSet('a', id, a);
    return a;
  }

  updateAtom(id: number, patch: Partial<Atom>): void {
    const a = this.atoms.get(id);
    if (!a) return;
    this.touch('a', id);
    const n = { ...a, ...patch, id };
    if (n.nudge && n.depth === undefined) delete n.nudge;
    if (n.label !== a.label && !('ringH' in patch)) delete n.ringH;
    if (n.hybrid && !('hybrid' in patch) && (n.charge !== a.charge || n.radical !== a.radical)) { delete n.hybrid; if (!('hideCharge' in patch)) delete n.hideCharge; }
    // a contracted label's group belongs to the label it was made with: new label text (typed,
    // replaced, pasted or set in the Properties pane) stands for what it says, not the old group (#351)
    // (the mass number it kept was the group's attachment atom's: [13CH2]CC contracted as a label, #351)
    if ('label' in patch && n.label !== a.label && !('group' in patch)) {
      if (a.group && !('isotope' in patch)) n.isotope = 0;
      delete n.group;
    }
    // a multicentre point always sits in the middle of its atoms, wherever it is asked to go
    if (n.multi) { const c = this.centreOf(n); if (c) { n.x = c.x; n.y = c.y; } }
    this.rawSet('a', id, n);
    if ('label' in patch && n.label !== a.label) {
      // the label characters its bonds met (ChemDraw's BeginAttach/EndAttach) no longer name the same ones
      for (const bid of this.adj.get(id) ?? []) {
        const b = this.bonds.get(bid);
        const [key, end] = b?.a1 === id ? ['beginAttach', 'beginEnd'] as const : ['endAttach', 'endEnd'] as const;
        if (!b || (b[key] === undefined && b[end] === undefined)) continue;
        this.touch('b', bid);
        const next: Bond = { ...b };
        delete next[key];
        delete next[end];
        this.rawSet('b', bid, next);
      }
    }
    if (n.x !== a.x || n.y !== a.y || patch.multi) {
      for (const bid of this.adj.get(id) ?? []) this.noteBondLength(this.bonds.get(bid)!);
      // (a point stands for atoms, never for other points: in a damaged file whose points name each other, following
      // each one from the next doubled the work with every point, and a small file never finished opening)
      if (!n.multi) for (const c of [...(this.centresOf.get(id) ?? [])]) this.updateAtom(c, {});
    }
  }

  moveAtoms(ids: Iterable<number>, dx: number, dy: number): void {
    const list = [...ids];
    const doubles = this.depthDoubles(list);
    for (const id of list) {
      const a = this.atoms.get(id);
      // (a 3-D place kept with it, in the page's frame, moves with it: see Atom.xyz)
      if (a) this.updateAtom(id, { x: a.x + dx, y: a.y + dy, ...(a.xyz ? { xyz: [a.xyz[0] + dx, a.xyz[1] + dy, a.xyz[2]] as [number, number, number] } : {}) });
    }
    if (doubles.length) this.recheckDepthDoubles(doubles, new Set(list));
  }

  /**
   * The double bonds by the atoms `ids` drawn in perspective (both ends and the first other
   * neighbour of each, by id, with depths: as keepDepthDoubles in the molfile reads them), with
   * where those four atoms are now. See recheckDepthDoubles.
   */
  private depthDoubles(ids: number[]): { bond: number; four: number[]; was: [number, number, number][] }[] {
    if (!ids.some((id) => this.atoms.get(id)?.depth !== undefined)) return [];
    const near = new Set(ids);
    for (const id of ids) for (const o of this.neighbors(id)) near.add(o.id);
    const out: { bond: number; four: number[]; was: [number, number, number][] }[] = [];
    const seen = new Set<number>();
    for (const id of near) for (const bid of this.adj.get(id) ?? []) {
      const b = this.bonds.get(bid)!;
      if (b.order !== 2 || seen.has(bid)) continue;
      seen.add(bid);
      const first = (end: number, partner: number) => this.neighbors(end).map((a) => a.id).filter((o) => o !== partner).sort((p, q) => p - q)[0];
      const four = [b.a1, b.a2, first(b.a1, b.a2), first(b.a2, b.a1)];
      const at = four.map((k) => (k === undefined ? undefined : this.atoms.get(k)));
      if (at.some((a) => a?.depth === undefined)) continue;
      out.push({ bond: bid, four, was: at.map((a) => spaceOf(a!)) });
    }
    return out;
  }

  /**
   * A group moved across a double bond's line in the page by hand (or the line moved past it)
   * changes the bond's E or Z, as the picture shows. Depths kept from a turn, or from a chair or
   * boat beside it, would still say the old one where the molfile reads E or Z from depths (the
   * bond seen nearly edge-on, or beside a chair or boat: keepDepthDoubles), so the moved neighbour's
   * depth is set to agree with the picture in 3-D too, or dropped with its 3-D position when
   * no depth within reach agrees. Review of #795.
   */
  private recheckDepthDoubles(doubles: { bond: number; four: number[]; was: [number, number, number][] }[], moved: Set<number>): void {
    // cis (1) or trans (−1) as the picture shows it: the two neighbours on one side of the bond's line or not
    const picture = (p: [number, number, number][]) => {
      const side = (k: number) => Math.sign((p[1][0] - p[0][0]) * (p[k][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[k][0] - p[0][0]));
      return side(2) * side(3);
    };
    const read = (p: [number, number, number][]) => { const ct = cisTrans3d(p[0], p[1], p[2], p[3]); return ct === 'c' ? 1 : ct === 't' ? -1 : 0; };
    for (const { bond, four, was } of doubles) {
      const at = four.map((k) => this.atoms.get(k));
      if (!this.bonds.has(bond) || at.some((a) => a?.depth === undefined)) continue;
      const now = at.map((a) => spaceOf(a!));
      const p0 = picture(was), p1 = picture(now);
      if (!p0 || !p1 || p0 === p1) continue;
      // (nearly in line with the bond, as all are seen edge-on, the picture shows no side: a nudge there changes nothing)
      const off = (n: number) => Math.abs((now[1][0] - now[0][0]) * (now[n][1] - now[0][1]) - (now[1][1] - now[0][1]) * (now[n][0] - now[0][0])) / (Math.hypot(now[1][0] - now[0][0], now[1][1] - now[0][1]) || 1);
      const [o1, o2] = [off(2), off(3)].sort((a, b) => a - b).map((d) => d / (this.style.bondLength || 14.4));
      if (o2 < 0.1 || (o1 < 0.05 && o2 < 0.25)) continue;
      // (E or Z as the picture now shows it)
      const want = p1;
      // the neighbour to set: one that moved (or the first)
      const k = moved.has(four[2]) || !moved.has(four[3]) ? 2 : 3;
      const L = Math.hypot(was[1][0] - was[0][0], was[1][1] - was[0][1], was[1][2] - was[0][2]) || 1;
      // (the depth nearest the one that puts it in the plane of the bond and the other end's
      // neighbour, so a flat alkene stays flat and a later turn's picture shows what its depths
      // say; prefer a change within two bonds of where it was)
      const [e, f, o] = k === 2 ? [now[0], now[1], now[3]] : [now[1], now[0], now[2]];
      const ax = [f[0] - e[0], f[1] - e[1], f[2] - e[2]], ov = [o[0] - e[0], o[1] - e[1], o[2] - e[2]];
      const nrm = [ax[1] * ov[2] - ax[2] * ov[1], ax[2] * ov[0] - ax[0] * ov[2], ax[0] * ov[1] - ax[1] * ov[0]];
      const z0 = now[k][2];
      const flat = Math.abs(nrm[2]) > 1e-9 * Math.hypot(...nrm) ? e[2] - (nrm[0] * (now[k][0] - e[0]) + nrm[1] * (now[k][1] - e[1])) / nrm[2] : z0;
      const zs = [flat, z0];
      for (let j = 1; j <= 40; j++) zs.push(z0 + j * L / 20, z0 - j * L / 20);
      const near = zs.filter((z) => Math.abs(z - z0) <= 2 * L).sort((p, q) => Math.abs(p - flat) - Math.abs(q - flat));
      // A foreshortened bond can need a larger change to reach its plane. Nearly edge-on,
      // the intersection can be arbitrarily far away, so bound this last try as well.
      if (Number.isFinite(flat) && Math.abs(flat - z0) <= 8 * L && !near.includes(flat)) near.push(flat);
      const best = near.find((z) => read(now.map((v, i) => (i === k ? [v[0], v[1], z] as [number, number, number] : v))) === want);
      if (best === undefined) this.updateAtom(four[k], { depth: undefined, xyz: undefined });
      else if (best !== z0) {
        const a = at[k]!;
        this.updateAtom(four[k], { depth: best, ...(a.xyz ? { xyz: [now[k][0], now[k][1], -best] as [number, number, number] } : {}) });
      }
    }
  }

  removeAtom(id: number): void {
    if (!this.atoms.has(id)) return;
    for (const bid of [...(this.adj.get(id) ?? [])]) this.removeBond(bid);
    const centres = [...(this.centresOf.get(id) ?? [])];
    this.touch('a', id);
    this.rawSet('a', id, null);
    // a multicentre point loses the atom, and goes once fewer than two are left
    for (const c of centres) {
      const ca = this.atoms.get(c);
      if (!ca?.multi) continue;
      const rest = ca.multi.filter((m) => m !== id && this.atoms.has(m));
      const ring = ca.ringOf?.filter((m) => m !== id && this.atoms.has(m));
      if (rest.length < 2) this.removeAtom(c);
      else this.updateAtom(c, { multi: rest, ...(ca.ringOf ? { ringOf: ring } : {}) });
    }
  }

  addBond(a1: number, a2: number, order = 1, display: BondDisplay = 'solid', extra: Partial<Bond> = {}): Bond {
    // an atom typed on its own with the Text tool (N or NH2: just what is written) is an atom
    // like any other once it is bonded, its hydrogens worked out and shown (benzene on N is pyridine)
    for (const at of [a1, a2]) {
      const a = this.atoms.get(at);
      if (a?.asTyped) this.updateAtom(at, { asTyped: undefined, ...(a.label && ELEMENT_WITH_H.exec(a.label)?.[1] === SYMBOLS[a.z] ? { label: null } : {}) });
    }
    const id = extra.id ?? this.newId();
    this.touch('b', id);
    const b: Bond = { id, a1, a2, order, display, dpos: 'auto', ...extra };
    // (a second line's style given for an order that has none is not kept, as updateBond has it)
    if (!line2Fits(b.order, b.line2)) delete b.line2;
    this.rawSet('b', id, b);
    // (a ring bond taken off and drawn again bold or as a wedge, as one given that look; not one of a file being read, whose bonds come one by one)
    if (!this.tx?.bulk) this.setsWavy(b);
    return b;
  }

  /**
   * A bond drawn along a chair's or boat's ring, a wedge or a plain bold, hashed or dashed one, says what the wavy bond the shape drew at the atom it is
   * read for left open: that bond is plain now, its place still noted as not given.
   */
  setsWavy(now: Bond): void {
    if (now.order !== 1 || now.display === 'solid' || now.display === 'wavy') return;
    // (no atom of a chair's ring has more than a few bonds: a metal with thousands isn't looked through for each one drawn to it)
    const wavy = [now.a1, now.a2].filter((at) => this.degree(at) <= 8).flatMap((at) => (this.adj.get(at) ?? []).map((bid) => this.bonds.get(bid)!).filter((w) => w.id !== now.id && w.a1 === at && w.shapeWavy && w.display === 'wavy'));
    const at = wavy.length && this.ringThroughBond(now.id) && stereoSense(now) !== 'either' ? stereoAnchor(this, now) : null;
    for (const w of wavy) if (w.a1 === at) this.updateBond(w.id, { display: 'solid', faceGuessed: true });
  }

  /**
   * Whether a wedge just drawn, or turned end for end, on a chair's bond to a group takes the note that its face is not
   * given (faceGuessed): from the ring to a group that starts with a double bond, a face from then on, plain again too.
   * To another group, or where either end can be the ring's, the note stays, and the wedge is read while it is there (ring-views.ts).
   */
  private saysFace(now: Bond): boolean {
    const inRing = (at: number) => (this.adj.get(at) ?? []).some((bid) => bid !== now.id && this.ringThroughBond(bid) !== null);
    return (this.adj.get(now.a2) ?? []).some((bid) => bid !== now.id && this.bonds.get(bid)?.order === 2) && !inRing(now.a2);
  }

  updateBond(id: number, patch: Partial<Bond>): void {
    const b = this.bonds.get(id);
    if (!b) return;
    this.touch('b', id);
    const next: Bond = { ...b, ...patch, id };
    // (a ChemDraw order kept from the file, 2.5 drawn as 2, goes once the bond is given an order, the one it is drawn as too)
    if (patch.order !== undefined && !('fileOrder' in patch)) delete next.fileOrder;
    if (next.hybrid && 'order' in patch && !('hybrid' in patch)) { delete next.hybrid; if (!('dpos' in patch)) next.dpos = 'auto'; }
    // (a chair's wavy bond given a look by hand, wavy again too, or another order, is no longer the
    // chair's; a recolor or another change that leaves its look keeps it)
    if (('display' in patch || 'order' in patch) && !('shapeWavy' in patch)) delete next.shapeWavy;
    // (a single bond's face the chair noted as not given is given once a wedge is drawn on it; any
    // other look, plain bold say, gives no face and keeps the note; a ring S=O's =O keeps its note,
    // as Bond.faceGuessed says)
    if (next.faceGuessed && ('display' in patch || (next.a1 === b.a2 && next.a2 === b.a1)) && next.order === 1 && !('faceGuessed' in patch)
      && (next.display === 'wedge' || next.display === 'hashWedge' || next.display === 'hollowWedge') && this.saysFace(next)) delete next.faceGuessed;
    if ('display' in patch || next.a1 !== b.a1) this.setsWavy(next);
    if ('faceGuessed' in patch && !patch.faceGuessed) delete next.faceGuessed;
    if ('fileOrder' in patch && patch.fileOrder === undefined) delete next.fileOrder;
    if (!next.sigma) delete next.sigma;
    // (a dashed, bold or hashed second line is a double bond's, and a dashed third line a triple bond's: a bond given another order loses it, so it doesn't come back when the bond is changed back)
    if (next.line2 && (!line2Fits(next.order, next.line2) || (next.order !== b.order && !('line2' in patch)))) delete next.line2;
    if ((next.a1 !== b.a1 || next.a2 !== b.a2) && !('beginAttach' in patch) && !('endAttach' in patch)) {
      // the label characters a bond meets go with their atoms: swapped with the ends, dropped for a new atom
      const at = (a: number) => (a === b.a1 ? b.beginAttach : a === b.a2 ? b.endAttach : undefined);
      const s = at(next.a1), e = at(next.a2);
      delete next.beginAttach; delete next.endAttach;
      if (s) next.beginAttach = s;
      if (e) next.endAttach = e;
    }
    if ((next.a1 !== b.a1 || next.a2 !== b.a2) && (b.beginEnd || b.endEnd) && !('beginEnd' in patch) && !('endEnd' in patch)) {
      // (and so do the ends of their labels)
      const at = (a: number) => (a === b.a1 ? b.beginEnd : a === b.a2 ? b.endEnd : undefined);
      next.beginEnd = at(next.a1); next.endEnd = at(next.a2);
    }
    if (!next.beginEnd) delete next.beginEnd;
    if (!next.endEnd) delete next.endEnd;
    // (a bond as read from its file is still so once the ends of its labels are said)
    if (this.source?.loaded?.has(b) && Object.keys(patch).every((k) => k === 'beginEnd' || k === 'endEnd')) this.source.loaded.add(next);
    this.rawSet('b', id, next);
  }

  removeBond(id: number): void {
    if (!this.bonds.has(id)) return;
    this.touch('b', id);
    this.rawSet('b', id, null);
  }

  addCaption(c: Omit<Caption, 'id'> & { id?: number }): Caption {
    const id = c.id ?? this.newId();
    this.touch('c', id);
    const cap: Caption = { ...c, id };
    this.rawSet('c', id, cap);
    return cap;
  }

  updateCaption(id: number, patch: Partial<Caption>): void {
    const c = this.captions.get(id);
    if (!c) return;
    this.touch('c', id);
    const next: Caption = { ...c, ...patch, id };
    this.rawSet('c', id, next.inBox && IN_BOX_KEYS.some((k) => k in patch) ? this.inItsBox(next) : next);
  }

  private inItsBox(c: Caption): Caption {
    return putInBox(c, c.ph ? this.textStyles?.[c.ph] : undefined, this.style.captionSize);
  }

  /** The slide's text styles changed (the slide master's): text in the middle or at the bottom of its box is put there again. Not an undo step of its own. */
  settleText(): void {
    for (const c of [...this.captions.values()]) {
      const next = c.ph ? this.inItsBox(c) : c;
      if (next !== c) this.rawSet('c', c.id, next);
    }
  }

  removeCaption(id: number): void {
    if (!this.captions.has(id)) return;
    this.touch('c', id);
    this.rawSet('c', id, null);
  }

  addArrow(a: Omit<Arrow, 'id'> & { id?: number }): Arrow {
    const id = a.id ?? this.newId();
    this.touch('r', id);
    const arr: Arrow = arcInBounds({ ...a, id });
    this.rawSet('r', id, arr);
    return arr;
  }

  updateArrow(id: number, patch: Partial<Arrow>): void {
    const a = this.arrows.get(id);
    if (!a) return;
    this.touch('r', id);
    // (a new curve is no longer the arc of an ellipse the last one was, unless it comes with its own)
    const reshaped = 'bez' in patch && patch.bez !== a.bez && !('ellipse' in patch) && a.ellipse;
    this.rawSet('r', id, arcInBounds({ ...a, ...patch, ...(reshaped ? { ellipse: undefined } : {}), id }));
  }

  removeArrow(id: number): void {
    if (!this.arrows.has(id)) return;
    this.touch('r', id);
    this.rawSet('r', id, null);
  }

  addShape(s: Omit<Shape, 'id'> & { id?: number }): Shape {
    const id = s.id ?? this.newId();
    this.touch('s', id);
    const sh: Shape = { ...s, id };
    this.rawSet('s', id, sh);
    return sh;
  }

  updateShape(id: number, patch: Partial<Shape>): void {
    const s = this.shapes.get(id);
    if (!s) return;
    this.touch('s', id);
    this.rawSet('s', id, { ...s, ...inkPatch(s, patch), id });
    this.followGlue(id);
  }

  removeShape(id: number): void {
    if (!this.shapes.has(id)) return;
    this.touch('s', id);
    this.rawSet('s', id, null);
    this.followGlue(id);
  }

  /** Connectors stuck to a shape follow it when it moves or changes size, and come loose when it goes. */
  private followGlue(id: number): void {
    const s = this.shapes.get(id);
    for (const r of this.arrows.values()) {
      if (r.from?.shape !== id && r.to?.shape !== id) continue;
      const patch: Partial<Arrow> = {};
      if (r.from?.shape === id) { if (s) patch.tail = gluePoint(s, r.from.port); else patch.from = undefined; }
      if (r.to?.shape === id) { if (s) patch.head = gluePoint(s, r.to.port); else patch.to = undefined; }
      this.updateArrow(r.id, patch);
    }
  }

  /** Replace the whole document (e.g. after opening a file). Clears undo history. */
  loadFrom(other: Doc, own = false): void {
    // `own`: `other` is thrown away afterwards, so its things are taken rather than copied
    const take = <T>(e: T): T => (own ? e : clone(e));
    // (another drawing: what was first read of the one before says nothing of it)
    this.firstLabels = null;
    this.ownStereo?.forgetFirst?.();
    this.style = { ...other.style };
    this.background = other.background;
    this.page = other.page && { ...other.page };
    this.guides = copyGuides(other.guides);
    this.source = other.source;
    this.kept = other.kept.slice();
    this.nextId = Math.max(this.nextId, other.nextId);
    this.atoms.clear(); this.bonds.clear(); this.captions.clear(); this.arrows.clear(); this.shapes.clear();
    this.sigmaBondCount = 0;
    this.adj.clear(); this.centresOf.clear(); this.grid.clear(); this.atomCell.clear(); this.maxBondLen = 0; this.bondLenStale = false; this.bondLenShrunk = false;
    for (const a of other.atoms.values()) this.rawSet('a', a.id, take(a));
    for (const b of other.bonds.values()) this.rawSet('b', b.id, take(b));
    for (const c of other.captions.values()) this.rawSet('c', c.id, take(c));
    for (const r of other.arrows.values()) this.rawSet('r', r.id, arcInBounds(take(r)));
    for (const s of other.shapes.values()) this.rawSet('s', s.id, take(s));
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.allDirty = true;
    for (const w of this.watches) { w.all = true; w.ids.clear(); }
    this.version++;
  }

  /**
   * Which drawing this document holds now: the same object until swap() brings another one in (and
   * again once it comes back), so work that waits (the chemistry engine, a dialog, the network) can
   * check it still has the drawing it started on.
   */
  get contentsKey(): object { return this.atoms; }

  /**
   * What the rules first said of the labels from ChemDraw's file, for a copy of this drawing (a duplicated or pasted slide):
   * a copy without it would take a label changed here since to be the file's still.
   */
  firstRead(): Map<string, string | null> | null {
    const here = this.ownStereo?.firstOf ? firstLabelsIn(this, this.ownStereo) : null;
    const all = new Map([...(this.firstLabels ?? []), ...(here ?? [])]);
    return all.size ? all : null;
  }

  /**
   * Exchange everything drawn, with its style, file, the ChemDraw objects kept for writing back
   * (`kept`, so they are saved with their own drawing) and undo history, with another document. A
   * slide deck keeps each slide in a document of its own and swaps the one being edited into
   * this one, so the editor, the checks and the chemistry engine always work on this document.
   * Watchers, live stereo labels and the commit hook stay with this document.
   * A step still open here (a drag going on) ends first, in the drawing it was made in: refusing it
   * would leave the caller partway, with a tab or slide that no longer has its drawing.
   */
  swap(other: Doc): void {
    if (other.tx) throw new Error('Cannot swap documents in the middle of an edit');
    this.commit();
    // (the labels as first read go with their drawing: a slide swapped out would otherwise trust a file's
    // (S) again after its wedge was changed)
    // (those of things deleted or labelled by hand since stay: undo brings them back)
    for (const d of [this, other]) if (d.ownStereo?.firstOf) {
      const here = firstLabelsIn(d, d.ownStereo);
      const now = new Map([...(d.firstLabels ?? []), ...(d.ownStereo.forgetFirst?.() ?? []), ...(here ?? [])]);
      d.firstLabels = now.size ? now : null;
    }
    const fields = ['style', 'background', 'page', 'guides', 'source', 'kept', 'textStyles', 'atoms', 'bonds', 'captions', 'arrows', 'shapes', 'adj', 'centresOf',
      'grid', 'atomCell', 'maxBondLen', 'bondLenStale', 'bondLenShrunk', 'sigmaBondCount', 'undoStack', 'redoStack', 'born', 'firstLabels'] as const;
    const a = this as unknown as Record<string, unknown>, b = other as unknown as Record<string, unknown>;
    for (const f of fields) { const t = a[f]; a[f] = b[f]; b[f] = t; }
    // ids stay unique across both, so things moved between them never clash
    this.nextId = other.nextId = Math.max(this.nextId, other.nextId);
    this.births = other.births = Math.max(this.births, other.births);
    for (const d of [this, other]) {
      d.allDirty = true;
      d.dirtyAtoms.clear(); d.dirtyBonds.clear(); d.dirtyRects.length = 0; d.dirtyCaptions.length = 0;
      for (const w of d.watches) { w.all = true; w.ids.clear(); }
      d.version++;
    }
  }

  /** A copy of everything drawn, to put back later with `restoreContents`. */
  contents(): Contents {
    return {
      atoms: [...this.atoms.values()].map(clone), bonds: [...this.bonds.values()].map(clone), captions: [...this.captions.values()].map(clone),
      arrows: [...this.arrows.values()].map(clone), shapes: [...this.shapes.values()].map(clone),
      ...(this.kept.length ? { kept: copyKept(this.kept) } : {}),
    };
  }

  /** Put back what `contents` copied, outside the undo history (the slide deck's own history does this). */
  restoreContents(c: Contents): void {
    this.bulk(() => {
      this.kept = soundKept(c.kept);
      for (const id of [...this.bonds.keys()]) this.rawSet('b', id, null);
      for (const id of [...this.atoms.keys()]) this.rawSet('a', id, null);
      for (const k of ['c', 'r', 's'] as const) for (const id of [...this.mapOf(k).keys()]) this.rawSet(k, id, null);
      for (const a of c.atoms) this.rawSet('a', a.id, clone(a));
      for (const b of c.bonds) this.rawSet('b', b.id, clone(b));
      for (const x of c.captions) this.rawSet('c', x.id, clone(x));
      for (const x of c.arrows) this.rawSet('r', x.id, arcInBounds(clone(x)));
      for (const x of c.shapes) this.rawSet('s', x.id, clone(x));
      if (!hybridsOnPage.allowed) hybridsPlain(this);
      // (kept without the orbitals on it, a molecule has all its bonds drawn)
      sigmaBonds(this);
    });
    this.allDirty = true;
  }

  /**
   * Build without undo tracking (file loading, tests). What names an atom it takes away is not
   * tidied, as a finished step's is (chem/gone-atoms.ts says why).
   */
  bulk(fn: () => void): void {
    // a step already open (a drag) is kept as it was, not folded into this or closed by it
    const outer = this.tx;
    this.tx = null;
    this.begin('bulk');
    this.tx!.bulk = true;
    try {
      fn();
    } finally {
      this.tx = outer;
      this.version++;
    }
  }

  // ---------------------------------------------------------------- queries

  neighbors(atomId: number): Atom[] {
    const out: Atom[] = [];
    for (const bid of this.adj.get(atomId) ?? []) {
      const b = this.bonds.get(bid)!;
      const other = b.a1 === atomId ? b.a2 : b.a1;
      const a = this.atoms.get(other);
      if (a) out.push(a);
    }
    return out;
  }

  bondBetween(a1: number, a2: number): Bond | undefined {
    for (const bid of this.adj.get(a1) ?? []) {
      const b = this.bonds.get(bid)!;
      if ((b.a1 === a1 && b.a2 === a2) || (b.a1 === a2 && b.a2 === a1)) return b;
    }
    return undefined;
  }

  degree(atomId: number): number {
    return this.adj.get(atomId)?.length ?? 0;
  }

  /**
   * Bond orders plus any radical electrons: what an atom's hydrogens are worked out from. Bonds
   * to metals count only as far as the atom's next normal valence has room for them, as the rest
   * are its lone pairs given to the metal: PPh₃ on a metal stays P (not PH), a chloride bridging
   * two metals stays Cl, a methyl on one is still CH₃, and a phosphonate's P(=O)(OEt)₂ or a
   * sulfonyl's SO₂R on one gains no H (its bond to the metal makes up P(V) or S(VI)).
   */
  valenceSum(atomId: number): number {
    const a = this.atoms.get(atomId);
    const rad = a ? radicalElectrons(a) : 0;
    // An odd ligand bonded to a metal through its middle (η⁵-cyclopentadienyl, η³-allyl, a
    // carboxylate's O–C–O) counts as the molfile writer writes it, whatever orders its bonds were
    // drawn with: one Kekulé form, and one atom the anion, with one bond fewer to give (the CH2 at an
    // allyl's end, the O of a formate), so the drawing's formula is the file's.
    // One drawn with a line from the metal to each of its atoms counts the same (lineLigands).
    const hapto = this.haptoWritten(atomId);
    let own = hapto?.anions.has(atomId) ? 1 : 0, toMetal = 0, aromatic = 0, oxide = false;
    for (const bid of this.adj.get(atomId) ?? []) {
      const b = this.bonds.get(bid)!;
      if (outsideValence(b)) { if (b.a2 === atomId && isOxideBond(this, b)) { own += 2; oxide = true; } continue; }
      if (hapto?.spokes.has(bid)) continue;
      const order = hapto?.kekule.get(bid) ?? b.order;
      if (isMetalAtom(this.atoms.get(b.a1 === atomId ? b.a2 : b.a1))) toMetal += order;
      else { own += order; if (order === 1.5) aromatic++; }
    }
    // A neutral ring chalcogen or a charged carbon in an odd-sized carbocyclic ring (cyclopentadienide,
    // tropylium) can have single bonds in its aromatic ring; a phenyl anion's or cation's, or a
    // 2-thienyl anion's (its S brings the lone pair), keeps a double bond. A single 1.5 bond still counts in full.
    // (a carbon labeled with its H or a group counts as the plain one does)
    if (a && (aromatic >= 2 && aromaticCarbonIon(a.z, ringCarbonCharge(a), aromatic) && this.inOddAromaticRing(atomId)
      || !a.label && aromatic === 2 && !a.charge && AROMATIC_CHALCOGENS.has(a.z))) own -= aromatic / 2;
    // so does a singlet carbene's, an imidazol-2-ylidene's C, with its pair and an empty orbital
    else if (a && a.z === 6 && a.radical === 'singlet' && aromatic === 2) own -= 1;
    // and a ring N between two aromatic bonds that has an H in a Kekulé structure of its ring
    // system (pyrrole's, indole's), not one that has a double bond (pyridine's, imidazole's N3)
    else if (a && aromatic === 2 && own === 3 && !toMetal && !rad && !a.label && !a.charge && (a.z === 7 || a.z === 15) && this.hasRingNH(atomId)) own -= 1;
    // (an oxide's O typed as O is that atom)
    if (toMetal && a && (!a.label || oxide) && !isMetalAtom(a)) {
      const room = metalBondRoom(a.z, own, a.charge, rad);
      if (room !== undefined) toMetal = Math.min(toMetal, room);
      // an anion next to a saturated onium (the C⁻ of a phosphonium ylide, Pd–CH₂⁻–P⁺Me₃, or the N⁻ of
      // an iminophosphorane) gives the metal its lone pair: an L donor like PR₃ (Miessler, Fischer and
      // Tarr, Inorganic Chemistry, 5th ed., section 13.3.1, Table 13.1), so the bond takes none of its
      // valence and it keeps its hydrogens (CH₂, not CH). An onium with a multiple bond (the N⁺ of an
      // azide, M–N⁻–N⁺≡N, or of a nitro group) is one resonance form of a covalent X ligand instead.
      if (a.charge < 0 && givesPairToMetal(a.z, a.charge, this.metalOrders(atomId), this.nextToOnium(atomId))) toMetal = 0;
    }
    return own + toMetal + rad;
  }

  /**
   * The Kekulé forms of the ligands bonded to a metal through their middle, or by a line to each
   * atom, as the molfile writer writes them (chem/hapto-kekule.ts), in this atom's structure. Found once for each
   * structure and version of the drawing, and not at all for an atom that can be in none: in a drawing with no hapto bond,
   * one with no metal of three bonds or more beside it.
   */
  haptoWritten(atomId: number): HaptoKekule | null {
    if (!this.centresOf.size && !(this.adj.get(atomId) ?? []).some((bid) => {
      const b = this.bonds.get(bid)!, o = b.a1 === atomId ? b.a2 : b.a1;
      return (this.adj.get(o)?.length ?? 0) >= 3 && isMetalAtom(this.atoms.get(o));
    })) return null;
    if (this.haptoMemo?.version !== this.version) this.haptoMemo = { version: this.version, got: new Map() };
    const memo = this.haptoMemo.got;
    if (!memo.has(atomId)) {
      const structure = this.fragmentOf(atomId), got = drawnHaptoKekule(this, structure);
      for (const id of structure) memo.set(id, got);
    }
    return memo.get(atomId)!;
  }
  private haptoMemo: { version: number; got: Map<number, HaptoKekule | null> } | null = null;

  /**
   * Does this unlabeled ring N (or P) between two aromatic bonds carry an H, as pyrrole's does and
   * pyridine's doesn't (see systemKekule)? Worked out once per ring system for each version of the drawing.
   */
  hasRingNH(atomId: number): boolean {
    if (this.nhMemo?.version !== this.version) this.nhMemo = { version: this.version, nh: new Map() };
    const memo = this.nhMemo.nh;
    if (!memo.has(atomId)) {
      const found = ringNH(this, atomId);
      memo.set(atomId, false);
      for (const [id, h] of found) memo.set(id, h);
    }
    return memo.get(atomId)!;
  }

  private nhMemo: { version: number; nh: Map<number, boolean> } | null = null;

  /** An atom's bonds that count (not dative, ionic or partial): to whom, their order, and whether to a metal. */
  private countedBonds(atomId: number): { other: number; order: number; metal: boolean }[] {
    return (this.adj.get(atomId) ?? []).map((bid) => this.bonds.get(bid)!).filter((b) => !outsideValence(b)).map((b) => {
      const other = b.a1 === atomId ? b.a2 : b.a1;
      return { other, order: b.order, metal: isMetalAtom(this.atoms.get(other)) };
    });
  }

  private metalOrders(atomId: number): number[] {
    return this.countedBonds(atomId).filter((b) => b.metal).map((b) => b.order);
  }

  /** Whether an atom is bonded to a saturated onium drawn as an element (chem/elements.ts, saturatedOnium). */
  private nextToOnium(atomId: number): boolean {
    return this.countedBonds(atomId).some(({ other, metal }) => {
      const n = this.atoms.get(other);
      if (metal || !n || n.label) return false;
      const bs = this.countedBonds(other);
      return saturatedOnium(n.z, n.charge, bs.map((b) => b.order), bs.some((b) => b.metal));
    });
  }

  bondOrderSum(atomId: number): number {
    let s = 0;
    for (const bid of this.adj.get(atomId) ?? []) {
      const b = this.bonds.get(bid)!;
      // a dative bond doesn't change either atom's hydrogens (H3N→BF3), nor does a partial bond
      if (outsideValence(b)) continue;
      s += b.order;
    }
    return s;
  }

  /** Connected atoms of the structure containing `atomId`. */
  fragmentOf(atomId: number): Set<number> {
    const seen = new Set<number>([atomId]);
    const stack = [atomId];
    while (stack.length) {
      const id = stack.pop()!;
      for (const n of this.neighbors(id)) {
        if (!seen.has(n.id)) { seen.add(n.id); stack.push(n.id); }
      }
      // a metal bonded to a ring through its middle is one structure with it
      const a = this.atoms.get(id);
      for (const m of [...(a?.multi ?? []), ...(this.centresOf.get(id) ?? [])]) {
        if (!seen.has(m) && this.atoms.has(m)) { seen.add(m); stack.push(m); }
      }
    }
    return seen;
  }

  /** All structures as sets of atom ids. */
  fragments(): Set<number>[] {
    const seen = new Set<number>();
    const out: Set<number>[] = [];
    for (const id of this.atoms.keys()) {
      if (seen.has(id)) continue;
      const f = this.fragmentOf(id);
      for (const x of f) seen.add(x);
      out.push(f);
    }
    return out;
  }

  /**
   * Whether an atom's smallest ring through one of its aromatic (1.5) bonds has an odd number of
   * atoms and no other π-donor: a carbocyclic ion like cyclopentadienide or tropylium, where the
   * charged carbon brings the ring's lone pair or empty orbital. In a ring with another donor (a
   * thiophene's S, a furan's O, a pyrrole's or N-methylimidazole's N–R, a B, or another charged
   * atom) that atom brings it instead, and the charged carbon keeps its place in a double bond.
   * At a fusion carbon each of its aromatic bonds' rings is looked at, so the answer doesn't depend
   * on the order its bonds were drawn in; rings of up to 9 (cyclononatetraenide) are found.
   */
  inOddAromaticRing(atomId: number): boolean {
    return this.oddAromaticRings(atomId).some((ring) => !ring.some((id) => id !== atomId && this.ringDonor(id)));
  }

  /**
   * The smallest rings through an atom's counted aromatic bonds (up to 9 atoms), keeping the
   * odd-sized ones. Only counted 1½ bonds between nonmetals can close these rings. (Up to 9 for
   * cyclononatetraenide; Circle Rings, kekulize and circledRingsThroughBond still stop at 8, so a
   * nine-membered ring is counted here but isn't given a circle: chemweavecoordinators#667. Only
   * the smallest ring through each bond is looked at, so at an atom shared by three rings one of
   * them can be missed.)
   */
  oddAromaticRings(atomId: number): number[][] {
    const out: number[][] = [];
    const aromatic = (b: Bond) => ringAromatic(this, b);
    for (const bid of this.adj.get(atomId) ?? []) {
      const ring = this.ringThroughBond(bid, 9, aromatic);
      if (ring && ring.length % 2 === 1) out.push(ring);
    }
    return out;
  }

  /** Whether a ring atom can give an aromatic ring two π electrons or an empty orbital (see inOddAromaticRing). */
  private ringDonor(id: number): boolean {
    const a = this.atoms.get(id);
    if (!a) return false;
    // A bare N or P symbol follows the element's donor rule. A carbon label such as
    // CMe still takes a ring double bond if it has room after all its bonds are counted.
    const pnictogen = a.z === 7 || a.z === 15;
    if (a.label && (!pnictogen || a.group || a.label !== SYMBOLS[a.z])) {
      // Count the aromatic bonds as singles to see if the label can take a double bond.
      const drawn = this.countedBonds(id).filter((b) => !b.metal)
        .reduce((sum, b) => sum + (b.order === 1.5 ? 1 : b.order), 0);
      // (a − that sits on the label's side group, the acid of CCO2, leaves the ring carbon as it is)
      const own = a.z === 6 && !a.group ? ringCarbonCharge(a) !== 0 : a.charge !== 0;
      return own || !ringCarbonLabel(atomLabelGraph(a, 1), drawn);
    }
    if (a.charge || a.z === 5) return true;
    if (AROMATIC_CHALCOGENS.has(a.z)) return true;
    return pnictogen && this.countedBonds(id).length >= 3;
  }

  /** Smallest ring through a bond (atom ids in order) using only accepted bonds if specified. */
  ringThroughBond(bondId: number, maxSize = 8, accept?: (b: Bond) => boolean): number[] | null {
    const b = this.bonds.get(bondId);
    if (!b || (accept && !accept(b))) return null;
    // BFS from a2 back to a1 without using the bond itself.
    const prev = new Map<number, number>([[b.a2, -1]]);
    let frontier = [b.a2];
    for (let depth = 1; depth < maxSize && frontier.length; depth++) {
      const next: number[] = [];
      for (const id of frontier) {
        for (const bid of this.adj.get(id) ?? []) {
          if (bid === bondId) continue;
          const bb = this.bonds.get(bid)!;
          if (accept && !accept(bb)) continue;
          const o = bb.a1 === id ? bb.a2 : bb.a1;
          if (prev.has(o)) continue;
          prev.set(o, id);
          if (o === b.a1) {
            const path = [o];
            let cur = id;
            while (cur !== -1) { path.push(cur); cur = prev.get(cur)!; }
            return path; // a1 … a2
          }
          next.push(o);
        }
      }
      frontier = next;
    }
    return null;
  }

  bounds(): Rect | null {
    // (asked for by every tile of a repaint, for the page; the same until the drawing changes)
    if (this.boundsMemo?.version === this.version) return this.boundsMemo.box && { ...this.boundsMemo.box };
    const box = this.measureBounds();
    this.boundsMemo = { version: this.version, box };
    return box && { ...box };
  }

  private boundsMemo: { version: number; box: Rect | null } | null = null;
  private extentMemo = new WeakMap<Caption, { size: number; ts: unknown; box: Rect }>();

  /**
   * The room a caption takes, as bounds() counts it: its text measured (every line of it), at
   * least the stored width when it has one (a file's; text made bigger since runs past it). Turned
   * text: the box round it as it is turned.
   */
  captionExtent(c: Caption): Rect {
    // (a guess past a short caption at the page's edge adds a page; each caption's layout is kept
    // while it, the caption size and the text styles stay the same, so a drag doesn't lay out every one)
    // (a slide's title or text with no size of its own is as big as its master has it)
    const ts = this.textStyles, base = c.ph ? ts?.[c.ph] : undefined, size = base?.size ?? this.style.captionSize;
    let memo = this.extentMemo.get(c);
    if (!memo || memo.size !== size || memo.ts !== ts) {
      memo = { size, ts, box: layoutText(ts ? { ...c, runs: applyBase(c.runs, base), single: PPT_SINGLE } : c, size, (t, s, _f, st) => arialWidth(t, s, st.includes('bold'))).box };
      this.extentMemo.set(c, memo);
    }
    const b = memo.box;
    const bottom = Math.max(c.y + 4, c.y + b.y2, c.fit && c.boxH ? c.y + b.y1 + c.boxH : -Infinity);
    const box = { x1: c.x + Math.min(0, b.x1), y1: Math.min(c.y - 10, c.y + b.y1), x2: c.x + Math.max(b.x2, c.width ?? -Infinity), y2: bottom };
    return c.rot ? boxOf(turnedCorners(box, c, c.rot)) : box;
  }

  private measureBounds(): Rect | null {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    const grow = (x: number, y: number) => { if (x < x1) x1 = x; if (y < y1) y1 = y; if (x > x2) x2 = x; if (y > y2) y2 = y; };
    for (const a of this.atoms.values()) grow(a.x, a.y);
    for (const c of this.captions.values()) { const b = this.captionExtent(c); grow(b.x1, b.y1); grow(b.x2, b.y2); }
    for (const r of this.arrows.values()) for (const p of arrowPoints(r, 12, turnsIn(this.shapes))) grow(p.x, p.y);
    // (a shape as painted: turned, a bracket's other half, a shadow; #797, from #753)
    for (const s of this.shapes.values()) { const b = paintedBox(s, this.style.lineWidth); grow(b.x1, b.y1); grow(b.x2, b.y2); }
    if (x1 === Infinity) return null;
    return { x1, y1, x2, y2 };
  }
}

/**
 * The same data, whatever order their fields were set in (a run's { text, bold } and { bold, text }),
 * a field set to undefined counting as left out.
 */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b || (a !== a && b !== b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    // (by its indexes: every() passes over an array's holes)
    if (a.length !== (b as unknown[]).length) return false;
    for (let i = 0; i < a.length; i++) if (!sameData(a[i], (b as unknown[])[i])) return false;
    return true;
  }
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => sameData((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Whether a finished step leaves everything it touched as it was. (Compared field by field: written out as text, a video on a slide would be copied twice at every move.) */
function unchanged(tx: UndoEntry): boolean {
  for (const [key, was] of tx.before) {
    const now = tx.after.get(key) ?? null;
    if (was === now) continue;
    if (!was || !now || !sameData(was, now)) return false;
  }
  return true;
}

/** The order this program draws for a ChemDraw order it has no bond for (fileOrder): 2.5 as 2, 3.5 as 3, 4.5 to 6 as 4. Null for any other. */
export function fileOrderShown(order: string): number | null {
  const n = /^\s*\d+(\.\d+)?\s*$/.test(order) ? Number(order) : NaN;
  return [2.5, 3.5, 4.5, 5, 5.5, 6].includes(n) ? Math.min(4, Math.floor(n)) : null;
}

/**
 * The arrow with its arc less than a whole turn, as an arc between two points is (boundSweep): a
 * pasted drawing's or a file's sweep of turns upon turns, or one that is no number, would otherwise
 * be drawn as a huge or misshapen arc, or not at all. Every way an arrow comes into a drawing goes
 * through here, so the screen, hit tests, paths and files all see the same arc. The same object when
 * nothing changes.
 */
export function arcInBounds<A extends Pick<Arrow, 'sweep'>>(a: A): A {
  // (a ChemDraw ellipse's angle is left as it is: its curve is the Bézier pieces made from it, which
  // it must still match to be written back as that arc, and the pieces were made no more than a turn
  // round, as ellipseArcPoints makes them; a file's angle past a turn is brought in range as it is read)
  const sweep = boundSweep(a.sweep ?? 0);
  if (sweep === (a.sweep ?? 0) || (a.sweep === undefined && !sweep)) return a;
  return { ...a, sweep };
}
