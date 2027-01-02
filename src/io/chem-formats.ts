// Other programs' chemistry files, opened as drawings and written from them: MDL molfiles
// (V2000 and V3000), SD files, RXN reaction files (V2000 and V3000), Marvin documents (MRV),
// Ketcher's KET, Chemical Markup Language (CML) and ChemDoodle JSON.
//
// Each reader turns its file into a plain scene (molecules with their atoms and bonds, reaction
// arrows, + signs and text, in the file's own units) and sceneToDoc draws the scene at the
// drawing's bond length. Writing goes the other way: docToScene reads the drawing's structures
// (through the molfile writer, so labels like OMe are written out as atoms), its straight arrows,
// + signs and text, and each writer puts the scene in its format.
//
// Written from each format's published description:
// - molfiles, SD and RXN files: BIOVIA's "CTfile Formats" (the V2000 and V3000 connection tables,
//   M  CHG/ISO/RAD/STY/SAL/SMT lines, A alias lines, $RXN and $RXN V3000 headers);
// - MRV: ChemAxon's Marvin Documents format (cml/MDocument/MChemicalStruct, molecule with
//   atomArray in either form, bondArray with bondStereo W/H, reaction with reactantList,
//   agentList, productList and arrow, MReactionSign, MTextBox, MPolyline), checked against the
//   example files of RDKit's BSD-licensed Marvin reader tests;
// - KET: the JSON schema in EPAM's Apache-licensed Ketcher (root.nodes with $ref molecules,
//   arrow and plus nodes, y upwards, bond types 1–4 and stereo 1/4/6 as in molfiles);
// - CML: the CML schema at xml-cml.org (molecule, atomArray/atom with elementType, x2, y2,
//   formalCharge, isotopeNumber, hydrogenCount; bondArray/bond with atomRefs2, order and
//   bondStereo; reaction with reactantList and productList);
// - ChemDoodle JSON: iChemLabs' published ChemDoodle JSON format (m molecules with a atoms and b
//   bonds, s shapes with Line arrows; y downwards).
// ACD/ChemSketch's .sk2 has no published description, so it isn't read (ChemSketch saves MOL).

import { sdTitle, titleCut } from './sd-text';
import { C4W_NS, c4wBondLook, cmlBondOrder, cmlLabel, MAX_CML_LABEL, saidLabel, stereoMark } from './cml';
import { Doc, PARTIAL, pairsToGive, enhancedGroupsFor, enhancedGroupsFrom, usedStereoGroups, keepOnPage, shiftDrawing, type Arrow, type BondDisplay, type Caption, type EnhancedStereo, type StepRoles, type UsedStereoGroups } from '../model';
import type { DocStyle } from '../style';
import { graphSmilesOf } from '../chem/group-smiles';
import { ETA_LIGAND_VALENCE, elementNumber, groupNumber, hasImplicitH, implicitHydrogens, isMetal, spinOneIsSinglet, SYMBOLS, v2000LineMass } from '../chem/elements';
import { hLabel, statedHLabel } from '../chem/hydrogen-count';
import { inCisRing } from '../chem/stereo-ring';
import { ADDUCT_MOST, bondsByAtomIndex, eitherDoubles, type MRepeat, molProgramLine, needsV3000, numberedRGroup, repeatsToWrite, savedMolfile, toMolfile, v2000Molfile, v3000Ctab, v3000Molfile, type CtabExtra, type MAtom, type MBond, type MolExport, type MolfileOptions, type MSgroup, type RepeatToWrite } from '../chem/molfile';
// (first written here: the readers that import it from here still can)
export { repeatsToWrite };
import { chargedParts } from '../chem/counterion';
import { arrowHidden, plainMeasure, reactionSteps, schemeItems, itemFinder } from '../chem/reaction';
import { cxLeftOutNote, RD_RECORD, rxnV2000Counts, v30Continued, v30Indent, v30Line, v30Words } from '../chem/reaction-io';
import { allSpecies, captionReading, captionSpecies, contactAtom, isListedCation, loneIonAsFiled, placeSpecies, readSpecies, signedCharge, takesContact, type PlacedSpecies, netCharge } from '../chem/species';
import { newBracketPair } from '../editor/groups';
import type { Measure } from '../editor/arrange';
import { givenPairs } from '../chem/given-pairs';
import { repeatGroups, expandNumbered, numberedLeft, repeatCount, visibleRepeatGroups, REPEAT_FILE_CAP, speciesDrawnOut, marksKept, type RepeatExpansion, type RepeatGroup, type Round, withoutIons, withoutStrays } from '../chem/polymer';
import { isPolymer } from '../chem/polymer-smiles';
import { v2000Counts, v2000Lines } from '../chem/engine-guard';
import { FLAT_Z, is3D, type Flattened } from './molfile-3d';
import { parseNoDoctype, xmlChars } from './xml';
import { carboxylateEnds } from '../chem/bridge-net';
import { metalLigandAtoms, saysOwnCharge } from '../chem/hapto-kekule';
import { endsOfCharacter } from '../chem/label-ends';
import { labelJoinAt, atomLabelGraph, CARBONYL_AS_DRAWN, chargedDiatomic, countedInBrackets, diatomicOrder, isCarbonylLabel, isGenericLabel, kekuleForms, kekulize, labelGraph, linkRead, MAX_LABEL_ATOMS, sameGroupGraph, type MiniGraph } from '../chem/labels';
import { labelCharge } from '../label-charge';
import { plainText } from '../richtext';
import { arialWidth } from '../text-metrics';
import { addChiralFlag, chiralPrefs, flagOwners, type ChiralFlag } from '../chem/chiral-flag';
import { hasLabelStereo, laidOutDouble, hasStereoMarks } from '../chem/label-stereo';
import { maxOf, minOf, pushAll } from './min-max';
import { bringNear, FAR_NOTE, MAX_PLACE, soundLengths, soundNumbers, type PlaceIn } from './far-places';
import { clearOfUnits, KET_MAX_COUNT, MAX_REPEAT_UNITS, placeRepeatUnits, unitsFit, type RepeatUnit } from './repeat-units';
import { bridgeOrder } from '../chem/diatomic-bridge';

// ---------------------------------------------------------------- the plain scene

export interface FAtom {
  /** Element symbol, or the label of a group (Ph, OMe, R1, *). */
  sym: string;
  x: number;
  y: number;
  charge?: number;
  iso?: number;
  /** Molfile radical code: 1 singlet, 2 doublet, 3 triplet. */
  rad?: number;
  /** Atom-atom map number in a reaction. */
  map?: number;
  /** Enhanced stereo: absolute, or in an and (racemic) or or (one unknown form) group. */
  enh?: EnhancedStereo;
  /**
   * `sym` is a label (an abbreviation contracted from its superatom group, or an alias), kept as
   * written whatever it spells: Ts is tosyl, Ac acetyl and Ar aryl here, not tennessine, actinium or argon.
   */
  label?: boolean;
  /**
   * Hydrogens the file states, not counting hydrogen atoms drawn: from a molfile's valence (V2000
   * vvv, V3000 VAL=) or CML's hydrogenCount. Undefined when the file leaves them to the valence rule.
   */
  hCount?: number;
  /** Its hydrogens are plain CML's hydrogenCount alone, which a file gives for every atom and so says nothing of a label: see ownChargesShown. */
  hCounted?: true;
  /** The hydrogens stated are shown (OH) though the valence rule gives as many: see haptoRings. */
  showH?: true;
  /**
   * An atom list (V2000 M  ALS or atom list block, V3000 [C,N], KET atom-list): true for one of more than one element,
   * read as its first (the rest of the list is not kept); 'not' for a NOT list, kept as its text (a label); 'empty'
   * for a list of no elements, read as A (any atom).
   */
  list?: true | 'not' | 'empty';
  /** A query atom with query properties (Marvin mrvQueryProps, a molfile's SUB, UNS, RBC, H count or stereo care), read as a plain atom. */
  query?: true;
  /** Its label was longer than MAX_CML_LABEL characters in the file and was cut (counted for queryNotes). */
  cut?: true;
  /** A label with R/S of its own inside, which has no wedge left once contracted: its centres marked abs in the file, or not (what a chiral flag then says). */
  inner?: 'abs' | 'unmarked';
  /** An element's atom with an alias that can't be read as chemistry: shown as that text, so out of the formula. */
  unread?: true;
}
export type FStereo = 'wedge' | 'hash' | 'wavy';
export interface FBond {
  a: number;
  b: number;
  /** 1, 2, 3, 1.5 (aromatic), 0.5 (partial). */
  order: number;
  stereo?: FStereo;
  dative?: boolean;
  /** The character of the label it meets, at each end (contract: a label with a bond at each end). */
  atA?: number;
  atB?: number;
  /** A hydrogen bond (a the H): V3000 and KET bond type 10. */
  hbond?: boolean;
  /**
   * A multicentre bond (V3000 ENDPTS= and ATTACH=; BIOVIA CTfile Formats): one end a "*" atom
   * standing for these atoms together, bonded to all of them (hapto, 'all') or to one of them
   * (a variable attachment, 'any').
   */
  endpts?: number[];
  attach?: 'all' | 'any';
  /** A query bond (molfile and KET types 5 to 8: single or double, single or aromatic, double or aromatic, any), read as a single bond. */
  query?: true;
  /** A look a CML file gives beside its stereo mark (c4wBondLook), which `stereo`, `dative` and `hbond` can't say. */
  look?: 'hash' | 'bold' | 'dash' | 'ionic' | 'hollowWedge' | 'wavyWedge';
  /** A group a chair or boat placed with no face given, as a CML file says (Bond.faceGuessed). */
  faceGuessed?: true;
  /** A query's "in a ring" or "not in a ring" (V2000's rrr, V3000's TOPO=), left out. */
  topo?: true;
}
export type FRole = 'reactant' | 'agent' | 'product';
export interface FMol {
  atoms: FAtom[];
  bonds: FBond[];
  name?: string;
  role?: FRole;
  /**
   * Abbreviations written out as atoms (superatom S-groups), first atom the one bonded to the rest.
   * Only in a scene made from a drawing for writing: the readers put each back as one labelled atom.
   */
  sup?: { atoms: number[]; label: string }[];
  /** The molfile's chiral flag: the wedges show the absolute configuration. */
  chiral?: boolean;
  /**
   * Written here with the chiral flag 0: a structure whose wedged centres are in the absolute
   * collection (STEABS) had an Abs flag, beside structures without one (review F1d-R04).
   */
  absAsFlags?: boolean;
  /** Atoms of this molecule the file gives no place, left out (review F554). */
  leftOut?: number;
  /**
   * Numbered repeat groups, read from multiple groups this program wrote (only the shown unit's
   * atoms are kept): each group's brackets (x1, y1, x2, y2, the labelled one last), its count, and
   * whether they are round.
   */
  repeats?: { brackets: [number, number, number, number][]; label: string; round?: boolean; otherWay?: boolean }[];
  /**
   * Repeat groups by their atoms, with no brackets yet: as a Ketcher or Marvin file lists them
   * (placeRepeatUnits gives them their brackets), or, in a scene made from a drawing for writing one,
   * those not drawn out (a polymer's n, a count too large to draw out).
   */
  units?: RepeatUnit[];
  /**
   * In a scene made from a drawing for an SD or RXN file: every repeat group with its brackets and all
   * its atoms, as Save As MOL writes them (a number drawn out as a multiple group, any other as a repeat unit).
   */
  groups?: MRepeat[];
  /** Repeat groups of the file with no brackets here (placeRepeatUnits), for the note. */
  unitsLeft?: number;
  /** Bonds marked as in a ring, or not in one, inside the groups read as labels (contract). */
  topoLeft?: number;
  /** Copolymer, modification and other bracketed groups of the file, which a drawing has none of, for the note. */
  otherGroups?: number;
  /** Contracted Marvin groups with a bond at each end that hold more than their label says, for the note. */
  linkersLeft?: number;
  /** A molecule of an RXN file as a molfile's text, for a 3-D one (flattenScene). */
  asMolfile?: string;
  /** The atoms' depths, for a molecule a CML or Marvin file gives in 3-D alone (x3, y3 and z3, no x2 and y2): flattenScene. */
  depths?: number[];
  /** With `depths`: some are not known (a contracted group with places on the page alone), so it is no 3-D structure to lay out flat. */
  depthsPart?: boolean;
}
export type FArrowKind = 'synthesis' | 'retro' | 'equilibrium' | 'resonance';
export interface FScene {
  mols: FMol[];
  arrows: { x1: number; y1: number; x2: number; y2: number; kind?: FArrowKind }[];
  pluses: { x: number; y: number }[];
  /** Text, centred on (x, y). */
  texts: { x: number; y: number; text: string }[];
  /** y grows downwards in the file (ChemDoodle, Chem4Word's CML); otherwise upwards, as in molfiles. */
  yDown?: boolean;
  /** The file's usual bond length, for a file whose structures have no bonds to measure. */
  unit?: number;
  /**
   * A reaction with no arrow whose molecules stand where they were drawn (an RXN file, from any
   * program): kept there, with an arrow put between them, unless the file gives no usable places
   * (every atom at 0, 0, or molecules on top of one another); then laid out afresh.
   */
  keepPlaces?: boolean;
  /** Atoms the file gives no place (no x2/y2 nor x3/y3 in CML or Marvin), left out (review F554). */
  leftOut?: number;
  /** Atom lists read as their first element, NOT lists kept as text, empty lists read as A, and query bonds read as single bonds, in the whole file (see queryNotes). */
  queryAtoms?: number;
  queryNotLists?: number;
  queryEmptyLists?: number;
  queryProps?: number;
  queryBonds?: number;
  /** Bonds a query wants in a ring, or not in one, read without that. */
  queryRings?: number;
  /** ChemDraw element lists read as a label or plain atom (Find Structure in Files; readCdxml says so on opening). */
  queryElementLists?: number;
  /** Atom labels cut to MAX_CML_LABEL characters (Marvin and CML files, atom lists). */
  cutLabels?: number;
  /** Repeat groups the file has that could not be drawn with their brackets, so read as one unit (see queryNotes). */
  queryRepeats?: number;
  /** Copolymer, modification and other bracketed groups of the file, read as their atoms alone (see queryNotes). */
  queryGroups?: number;
  /** Repeat units joined head-to-head or either way around, read as head-to-tail (see queryNotes). */
  queryJoins?: number;
  /** Aliases on an element's atom that can't be read as chemistry (see queryNotes). */
  queryAliases?: number;
  /** Marvin groups with a bond at each end kept as their label, whose isotopes, radicals or atom map numbers it can't say (see queryNotes). */
  queryLinkers?: number;
  /** Places brought closer to the page as the scene was drawn (sceneToDoc; far-places.ts). */
  farPlaces?: number;
  /**
   * Each molecule is a molfile of its own (an SD file's records, an RXN file's components), whose AND and OR
   * groups are numbered from 1 in each: drawn together, a number one before it used goes to a free one. Not
   * for KET, Marvin or CML, whose group numbers are the whole file's (this program writes one molecule per
   * structure there, with the drawing's own numbers).
   */
  groupsPerMol?: true;
}

/** The kinds of chemistry file read here, by extension. */
export type ChemFormat = 'mol' | 'rxn' | 'mrv' | 'ket' | 'cml' | 'cdjson' | 'sdf';
export const FOREIGN_EXTENSIONS = ['mol', 'mdl', 'rxn', 'mrv', 'ket', 'cml', 'json'];

/** Which chemistry format a file is, from its extension and (for .json and unknown files) its contents; null for none of these. */
export function chemFormatOf(name: string, text: string): ChemFormat | null {
  const ext = (/\.([^.\\/]+)$/.exec(name)?.[1] ?? '').toLowerCase();
  const t = text.trimStart();
  if (ext === 'mol' || ext === 'mdl') return t.startsWith('$RXN') ? 'rxn' : 'mol';
  if (ext === 'rxn') return 'rxn';
  if (ext === 'mrv') return 'mrv';
  if (ext === 'ket') return 'ket';
  if (ext === 'cml') return 'cml';
  if (ext === 'sdf' || ext === 'sd') return 'sdf';
  if (t.startsWith('{')) {
    try {
      const j = JSON.parse(t);
      if (j && typeof j === 'object') {
        if (j.root && Array.isArray(j.root.nodes)) return 'ket';
        if (Array.isArray(j.m) || (Array.isArray(j.s) && j.s.some((s: { t?: string }) => s && s.t === 'Line'))) return 'cdjson';
      }
    } catch { /* not JSON */ }
    return null;
  }
  if (ext === 'json') return null;
  if (t.startsWith('$RXN')) return 'rxn';
  if (/^<\?xml[^>]*>\s*<cml\b[^>]*chemaxon/i.test(t) || /^<cml\b[^>]*chemaxon/i.test(t) || /<MDocument\b/.test(t.slice(0, 4000))) return 'mrv';
  if (/<(cml:)?(cml|molecule|reaction)\b/.test(t.slice(0, 2000)) && /xml-cml\.org/.test(t.slice(0, 4000))) return 'cml';
  return null;
}

// ---------------------------------------------------------------- molfiles

const RADICAL_OF = (rad: number | undefined) => rad === 1 ? 'singlet' as const : rad === 2 ? 'doublet' as const : rad === 3 ? 'triplet' as const : undefined;

/** The bond orders at atom i that count toward its valence (not hydrogen, dative or partial bonds). */
function bondSum(bonds: FBond[], i: number): number {
  return bonds.reduce((t, b) => t + (b.hbond || b.dative || b.look === 'ionic' || b.order < 1 || (b.a !== i && b.b !== i) ? 0 : b.order), 0);
}

/** bondSum of every atom at once, for a loop over a molecule's atoms (one pass over the bonds, not one per atom). */
function bondSums(bonds: readonly FBond[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const b of bonds) {
    if (b.hbond || b.dative || b.look === 'ionic' || b.order < 1) continue;
    out.set(b.a, (out.get(b.a) ?? 0) + b.order);
    if (b.b !== b.a) out.set(b.b, (out.get(b.b) ?? 0) + b.order);
  }
  return out;
}

/** Each atom's bonds, as indices into `bonds` in their order there. */
const bondsByAtom = (bonds: readonly FBond[]): Map<number, number[]> => bondsByAtomIndex(bonds);

/** The bonds inSmallRing has looked at for one molecule (its bondsByAtom). */
const ringLooked = new WeakMap<Map<number, number[]>, number>();

/** May inSmallRing go on through an atom with `n` bonds? Not after 20 million bonds looked at for the molecule: thousands of times what a real one takes, and a damaged file's would go on for minutes. */
function ringLooks(byAtom: Map<number, number[]>, n: number): boolean {
  const all = (ringLooked.get(byAtom) ?? 0) + n;
  if (n > 60 || all > 20_000_000) return false;
  ringLooked.set(byAtom, all);
  return true;
}

/**
 * Is bond i in a ring of up to seven atoms? Such a ring has its double bond cis, so a crossed
 * (wavy) double bond there leaves no E or Z open and is written plain, not "either" (as
 * drawnCisRing: from eight atoms, E or Z, (E)-cyclooctene). byAtom from bondsByAtom.
 */
function inSmallRing(m: FMol, i: number, byAtom: Map<number, number[]>): boolean {
  const { a, b } = m.bonds[i];
  // (an atom with more bonds than any real one has is no ring atom: a damaged file's, gone round again for each bond at it, takes minutes)
  return inCisRing(a, b, (x) => (ringLooks(byAtom, byAtom.get(x)?.length ?? 0) ? byAtom.get(x) ?? [] : []).flatMap((j) => {
    const e = m.bonds[j];
    if (j === i || e.hbond || e.dative || e.order < 1) return [];
    const o = e.a === x ? e.b : e.a;
    // (not through a metal, as an η² alkene drawn with a bond from each carbon, nor a label for a group)
    const at = m.atoms[o];
    const z = at && !at.label ? elementNumber(at.sym) : undefined;
    return z === undefined || isMetal(z) ? [] : [o];
  }));
}

/** The indices of the bonds touching any of these atoms, each once, in order (byAtom from bondsByAtom). */
function bondIndicesAt(byAtom: Map<number, number[]>, ids: Iterable<number>): number[] {
  const ks = new Set<number>();
  for (const i of ids) for (const k of byAtom.get(i) ?? []) ks.add(k);
  return [...ks].sort((u, v) => u - v);
}

/** The bonds touching any of these atoms, each once, in their order in `bonds` (byAtom from bondsByAtom). */
function bondsAt(bonds: readonly FBond[], byAtom: Map<number, number[]>, ids: Iterable<number>): FBond[] {
  return bondIndicesAt(byAtom, ids).map((k) => bonds[k]);
}

/** Hydrogens stated by molfile valences (V2000 vvv, V3000 VAL=): the valence less the bonds; 0 for "none" (V2000 15, V3000 -1, kept here as 0). */
function hFromValence(atoms: FAtom[], bonds: FBond[], vals: Map<number, number>): void {
  if (!vals.size) return;
  const sums = bondSums(bonds);
  for (const [i, v] of vals) if (atoms[i]) atoms[i].hCount = v <= 0 ? 0 : Math.max(0, v - Math.ceil((sums.get(i) ?? 0) - 1e-6));
}

/** The label that shows the hydrogens a file states for atom i (OH, CH, N), or null when the valence rule gives the same number. */
function statedLabel(m: FMol, i: number, z: number | undefined, sums: Map<number, number>): string | null {
  const a = m.atoms[i];
  if (a.hCount === undefined || a.label || z === undefined) return null;
  if (a.showH && a.hCount > 0) return hLabel(z, a.hCount);
  // (a transition metal on its own with four hydrogens or more is a hydride ion, ReH9 2− or FeH6 4−: a program that only guesses gives a metal fewer)
  if (a.hCount >= 4 && isMetal(z) && ((groupNumber(z) ?? 0) >= 3 && (groupNumber(z) ?? 0) <= 12) && !m.bonds.some((b) => b.a === i || b.b === i)) return hLabel(z, a.hCount);
  return statedHLabel(z, a.hCount, sums.get(i) ?? 0, a.charge ?? 0, RADICAL_OF(a.rad));
}

/**
 * A ring or allyl on a line from the metal to each of its atoms, once it is drawn: its atoms count no
 * bond for the lines (chem/hapto-kekule.ts), so one labelled with the hydrogens the file states (CH) for having
 * a line, as statedLabel counts it, is plain again where the drawing gives it those hydrogens by itself.
 */
function plainOnLines(doc: Doc, m: FMol, ids: readonly number[]): void {
  for (const [i, a] of m.atoms.entries()) {
    if (a.label || a.showH) continue;
    const atom = doc.atoms.get(ids[i]);
    if (!atom || atom.multi) continue;
    if (a.hCount === undefined) {
      // (a pyrrole's N on coordination bonds, with nothing stated, has the hydrogen its two ring bonds leave: shown as NH, as
      // the drawing has it, since a bare N there is a pyrrolyl's)
      if (atom.label || atom.charge || atom.radical || (atom.z !== 7 && atom.z !== 15)) continue;
      const own = (doc.adj.get(atom.id) ?? []).filter((bid) => doc.bonds.get(bid)!.display !== 'dative' && !m.bonds.some((b) => b.dative && doc.bondBetween(ids[b.a], ids[b.b])?.id === bid)).map((bid) => doc.bonds.get(bid)!.order);
      if (own.length === 2 && own[0] === 1 && own[1] === 1 && doc.haptoWritten(atom.id)?.spokes && doc.adj.get(atom.id)!.some((bid) => doc.haptoWritten(atom.id)!.spokes.has(bid))) doc.updateAtom(atom.id, { label: hLabel(atom.z, 1) });
      continue;
    }
    if (!atom.label) continue;
    // (the NH of a pyrrole says the ring is neutral: without it the ring would be a pyrrolyl)
    if (a.hCount > 0 && (atom.z === 7 || atom.z === 15)) continue;
    const spokes = doc.haptoWritten(atom.id)?.spokes;
    if (!spokes || !doc.adj.get(atom.id)?.some((bid) => spokes.has(bid))) continue;
    if (implicitHydrogens(atom.z, doc.valenceSum(atom.id), atom.charge) === a.hCount) doc.updateAtom(atom.id, { label: null });
  }
}

/**
 * A charge beside a metal ligand's own, as a carbon of ferrocene that lost a proton has: written out with the hydrogens that the file states for it, once
 * the ligand is drawn. With no label the charge would be read as the one the metal counts.
 */
function ownChargesShown(doc: Doc, m: FMol, ids: readonly number[]): void {
  let ligand: Set<number> | undefined;
  for (const [i, f] of m.atoms.entries()) {
    const a = f.charge && !f.label && f.hCount !== undefined && !f.hCounted ? doc.atoms.get(ids[i]) : undefined;
    if (a && !a.label && saysOwnCharge(doc, a, f.hCount!, () => (ligand ??= metalLigandAtoms(doc)))) doc.updateAtom(a.id, { label: hLabel(a.z, f.hCount!) });
  }
}

/**
 * The molecule of a molfile (V2000 or V3000), or null when it can't be read. Abbreviations
 * (superatom S-groups) come back as one atom with the label, unless `keepSup` (for writing a
 * drawing out again: the atoms stay, with the groups in `sup`). A numbered repeat group written here comes
 * back as its brackets and one unit, or with `allUnits` as the atoms of every unit, with no brackets.
 */
export function readMolfile(text: string, o: { keepSup?: boolean; allUnits?: boolean } = {}): FMol | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  return molAt(lines, 0, !!o.keepSup, !!o.allUnits)?.mol ?? null;
}

const ENGINE_LINE = (line = ''): boolean => line.slice(2, 10).trim() === 'RDKit';

/** The molecule starting at `start` (its name line) and the line after its M  END. */
function molAt(lines: string[], start: number, keepSup = false, allUnits = false): { mol: FMol; end: number } | null {
  const got = readMolAt(lines, start, keepSup, allUnits);
  // (the engine writes a halogen's cation alone, Cl⁺, with no valence, so one it leaves unstated is H2Cl⁺; other programs leave a drawn Cl⁺ unstated)
  if (got && ENGINE_LINE(lines[start + 1]) && got.mol.atoms.some((a) => a.charge === 1 && a.hCount === undefined)) {
    const sums = bondSums(got.mol.bonds);
    for (const [i, a] of got.mol.atoms.entries()) if (a.charge === 1 && a.hCount === undefined && !a.label && !a.rad && !sums.get(i) && ['F', 'Cl', 'Br', 'I', 'At'].includes(a.sym)) { a.hCount = 2; a.showH = true; }
  }
  return got;
}

function readMolAt(lines: string[], start: number, keepSup = false, allUnits = false): { mol: FMol; end: number } | null {
  const counts = lines[start + 3] ?? '';
  // written here (the header's program field): every abbreviation group in it is a label drawn here
  const ours = OUR_HEADER.test(lines[start + 1] ?? '');
  if (/V3000/.test(counts)) return v3000At(lines, start + 4, lines[start]?.trim(), keepSup, ours, allUnits);
  // (counts read as every reader reads them, v2000Counts: a bond count that isn't a whole number
  // reads the bond lines there are, as the engine's guard does)
  const na = parseInt(counts.slice(0, 3), 10);
  const c = v2000Counts(counts);
  if (!c || !Number.isFinite(na) || na < 0) return null;
  // (with a damaged bond count, an atom count that isn't a plain whole number, 2.5 or 1e2, is read
  // differently by each reader: not read at all; review of PR #1085)
  if (c.bonds === null && !/^ *\d+ *$/.test(counts.slice(0, 3))) return null;
  const guess = c.bonds === null ? v2000Lines(lines, start) : null;
  // (the bond lines there are, those skipped for naming an atom past the count among them)
  const nb = c.bonds ?? (guess ? guess.bonds.length + guess.skipped : 0);
  const atoms: FAtom[] = [];
  const vals = new Map<number, number>();
  // (the atoms given a mass by the atom block's mass difference)
  const massDiff: FAtom[] = [];
  for (let i = 0; i < na; i++) {
    const l = lines[start + 4 + i];
    if (l === undefined || l.startsWith('M  ')) return null;
    const sym = l.slice(31, 34).trim();
    if (!sym) return null;
    const ccc = parseInt(l.slice(36, 39), 10) || 0;
    const a: FAtom = { sym, x: parseFloat(l.slice(0, 10)) || 0, y: parseFloat(l.slice(10, 20)) || 0 };
    // the old charge column: 1 = +3, 2 = +2, 3 = +1, 4 = doublet radical, 5 = −1, 6 = −2, 7 = −3
    if (ccc >= 1 && ccc <= 7 && ccc !== 4) a.charge = 4 - ccc;
    if (ccc === 4) a.rad = 2;
    // (hhh, the hydrogens a query asks for plus one, bbb, the stereo care box, and HHH, no hydrogens
    // allowed: query fields, 0 on an ordinary atom; BIOVIA CTfile Formats 2020, V2000 atom block)
    if ([42, 45, 51].some((at) => parseInt(l.slice(at, at + 3), 10) > 0)) a.query = true;
    // the mass difference (columns 35 and 36: -3 to 4 from the most abundant isotope's mass number); any M  ISO line below
    // drops them all, as M  CHG does the charge column
    const dm = v2000LineMass(l);
    if (dm) { a.iso = dm; massDiff.push(a); }
    const map = parseInt(l.slice(60, 63), 10);
    if (map > 0) a.map = map;
    // vvv, the valence: 1–14, or 15 for none
    const vvv = parseInt(l.slice(48, 51), 10);
    if (vvv > 0 && vvv <= 15) vals.set(i, vvv === 15 ? 0 : vvv);
    atoms.push(a);
  }
  const bonds: FBond[] = [];
  for (let i = 0; i < nb; i++) {
    const l = lines[start + 4 + na + i];
    // (a record cut short: the next record, a blank line or a property line where a bond should be)
    if (l === undefined || l.startsWith('M  ') || l.startsWith('$$$$') || !l.trim()) return null;
    const ends = [parseInt(l.slice(0, 3), 10), parseInt(l.slice(3, 6), 10)];
    if (ends.some((n) => !Number.isFinite(n))) return null;
    const b = bondOf(parseInt(l.slice(0, 3), 10) - 1, parseInt(l.slice(3, 6), 10) - 1, parseInt(l.slice(6, 9), 10), parseInt(l.slice(9, 12), 10) || 0, false);
    // (rrr, 1 a ring bond and 2 a chain bond, is a query; BIOVIA CTfile Formats 2020, V2000 bond block)
    if (b && [1, 2].includes(parseInt(l.slice(15, 18), 10))) b.topo = true;
    if (b && atoms[b.a] && atoms[b.b]) bonds.push(b);
  }
  let i = start + 4 + na + nb;
  // atom lists (BIOVIA CTfile Formats, 2020, V2000): the old atom list block, as many lines as the counts line's
  // lll says (aaa atom, T for a NOT list, k elements, then each one's atomic number), and M  ALS lines (aaa atom,
  // nnn elements, T for a NOT list, then each one's symbol in four columns), which take their place; the atom's
  // own symbol is L
  const lists = new Map<number, { names: string[]; not: boolean }>();
  const nl = parseInt(counts.slice(6, 9), 10) || 0;
  // budget: one line of the file each
  for (let k = 0; k < nl && i < lines.length && /^\s*\d+ /.test(lines[i]) && !lines[i].startsWith('M  '); k++, i++) {
    const l = lines[i];
    const n = Math.min(parseInt(l.slice(9, 10), 10) || 0, 5);
    const names: string[] = [];
    for (let e = 0; e < n; e++) { const z = parseInt(l.slice(11 + e * 4, 14 + e * 4), 10); if (SYMBOLS[z]) names.push(SYMBOLS[z]); }
    lists.set(parseInt(l.slice(0, 3), 10) - 1, { names, not: l[4] === 'T' });
  }
  const sup = new Map<number, SupGroup>();
  const mul = new Map<number, MulGroup>();
  let chgSeen = false, alsSeen = false;
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith('M  END')) { i++; break; }
    if (l.startsWith('$$$$')) break;
    // A  n / text: an atom's alias, shown as its label
    if (l.startsWith('A  ')) {
      const n = parseInt(l.slice(3), 10) - 1;
      const alias = (lines[i + 1] ?? '').trim();
      if (atoms[n] && alias) {
        aliasAtom(atoms[n], alias);
        // (a D or T given by an alias is kept when M  ISO lines clear the mass differences; review of PR #1074)
        if (alias === 'D' || alias === 'T') { const k = massDiff.indexOf(atoms[n]); if (k >= 0) massDiff.splice(k, 1); }
      }
      i++;
      continue;
    }
    const pairs = (field: 'charge' | 'iso' | 'rad') => {
      const n = parseInt(l.slice(6, 9), 10);
      for (let k = 0; k < n; k++) {
        const idx = parseInt(l.slice(10 + k * 8, 13 + k * 8), 10) - 1;
        const v = parseInt(l.slice(14 + k * 8, 17 + k * 8), 10);
        if (atoms[idx] && Number.isFinite(v)) atoms[idx][field] = v;
      }
    };
    if (l.startsWith('M  CHG')) {
      // M  CHG lines replace the old charge column for the whole molecule
      if (!chgSeen) { for (const a of atoms) { delete a.charge; } chgSeen = true; }
      pairs('charge');
    } else if (l.startsWith('M  ISO')) {
      // M  ISO lines replace the atom block's mass differences for the whole molecule, as M  CHG lines its charges
      for (const a of massDiff.splice(0)) delete a.iso;
      pairs('iso');
    } else if (l.startsWith('M  RAD')) pairs('rad');
    else if (/^M {2}(SUB|UNS|RBC)/.test(l)) {
      // the substitution, unsaturation and ring bond counts a query asks for (0: none; BIOVIA CTfile
      // Formats 2020, property block)
      const n = parseInt(l.slice(6, 9), 10);
      // budget: a number of three digits at most (its columns in the line)
      for (let k = 0; k < n; k++) {
        const a = atoms[parseInt(l.slice(10 + k * 8, 13 + k * 8), 10) - 1];
        if (!a) break;
        if (parseInt(l.slice(14 + k * 8, 17 + k * 8), 10)) a.query = true;
      }
    }
    else if (l.startsWith('M  ALS')) {
      if (!alsSeen) { lists.clear(); alsSeen = true; }
      const n = Math.min(parseInt(l.slice(10, 13), 10) || 0, 20);
      const names: string[] = [];
      for (let e = 0; e < n; e++) { const sym = l.slice(16 + e * 4, 20 + e * 4).trim(); if (sym) names.push(sym); }
      lists.set(parseInt(l.slice(7, 10), 10) - 1, { names, not: l[14] === 'T' });
    } else if (l.startsWith('M  RGP')) {
      // M  RGP: the R-group number of each R# atom
      const n = parseInt(l.slice(6, 9), 10);
      // budget: a number of three digits at most (its columns in the line)
      for (let k = 0; k < n; k++) {
        const idx = parseInt(l.slice(10 + k * 8, 13 + k * 8), 10) - 1;
        const v = parseInt(l.slice(14 + k * 8, 17 + k * 8), 10);
        if (atoms[idx] && atoms[idx].sym === 'R#' && v > 0) atoms[idx].sym = 'R' + v;
      }
    } else if (l.startsWith('M  STY')) {
      const n = parseInt(l.slice(6, 9), 10);
      // budget: a number of three digits at most (its columns in the line)
      for (let k = 0; k < n; k++) {
        const id = parseInt(l.slice(10 + k * 8, 13 + k * 8), 10);
        const type = l.slice(14 + k * 8, 17 + k * 8).trim();
        if (type === 'SUP') sup.set(id, { atoms: [], label: '' });
        else if (type === 'MUL' || type === 'SRU') mul.set(id, { kind: type, atoms: [], parents: [], mult: 0, label: '', brackets: [] });
      }
    } else if (l.startsWith('M  SAL') || l.startsWith('M  SPA')) {
      const id = parseInt(l.slice(6, 10), 10);
      const m = mul.get(id);
      const into = l.startsWith('M  SPA') ? m?.parents : sup.get(id)?.atoms ?? m?.atoms;
      const n = parseInt(l.slice(10, 13), 10);
      // budget: a number of three digits at most (its columns in the line)
      for (let k = 0; k < n && into; k++) into.push(parseInt(l.slice(14 + k * 4, 17 + k * 4), 10) - 1);
    } else if (l.startsWith('M  SDI')) {
      // M  SDI sssnn4 x1 y1 x2 y2: a bracket of a multiple group
      const m = mul.get(parseInt(l.slice(6, 10), 10));
      const v = [0, 1, 2, 3].map((k) => parseFloat(l.slice(13 + k * 10, 23 + k * 10)));
      if (m && v.every(bracketPlace)) m.brackets.push(v as [number, number, number, number]);
    } else if (l.startsWith('M  SBT')) {
      const n = parseInt(l.slice(6, 9), 10);
      // budget: a number of three digits at most (its columns in the line)
      for (let k = 0; k < n; k++) { const m = mul.get(parseInt(l.slice(10 + k * 8, 13 + k * 8), 10)); if (m && parseInt(l.slice(14 + k * 8, 17 + k * 8), 10) === 1) m.round = true; }
    } else if (l.startsWith('M  SCN')) {
      const n = parseInt(l.slice(6, 9), 10);
      // budget: a number of three digits at most (its columns in the line)
      for (let k = 0; k < n; k++) { const m = mul.get(parseInt(l.slice(10 + k * 8, 13 + k * 8), 10)); if (m && otherWay(l.slice(14 + k * 8, 17 + k * 8))) m.otherWay = true; }
    } else if (l.startsWith('M  SMT')) {
      const id = parseInt(l.slice(6, 10), 10);
      const g = sup.get(id), m = mul.get(id);
      if (g) g.label = l.slice(11).trim();
      if (m) { m.label = l.slice(11).trim(); m.mult = /^\d+$/.test(m.label) ? Number(m.label) : 0; }
    } else if (l.startsWith('M  SDS EXP')) {
      // M  SDS EXP n sss …: superatom groups the file shows expanded (their atoms stay)
      const n = parseInt(l.slice(10, 13), 10);
      // budget: a number of three digits at most (its columns in the line)
      for (let k = 0; k < n; k++) { const g = sup.get(parseInt(l.slice(14 + k * 4, 17 + k * 4), 10)); if (g) g.expanded = true; }
    }
  }
  // (each listed atom read as the V3000 reader reads its list: atomListAtom)
  for (const [k, l] of lists) if (atoms[k]) Object.assign(atoms[k], atomListAtom(l.names, l.not));
  const chiral = parseInt(counts.slice(12, 15), 10) === 1;
  hFromValence(atoms, bonds, vals);
  const mol: FMol = { atoms, bonds, ...(lines[start]?.trim() ? { name: lines[start].trim() } : {}), ...(chiral ? { chiral } : {}) };
  for (const a of atoms) fixHydrogenIsotopes(a);
  if (keepSup) return { mol: withSup(mol, [...sup.values()]), end: i };
  if (!ours && mul.size) return { mol: othersUnits(mol, [...sup.values()], [...mul.values()]), end: i };
  const shown = mul.size ? shownUnits(mol, [...sup.values()], [...mul.values()], allUnits) : { mol, sup: [...sup.values()] };
  return { mol: contract(shown.mol, shown.sup, ours), end: i };
}

/**
 * A bond from molfile numbers (BIOVIA CTfile: order 1–4, 8 any, 9 coordination, 10 hydrogen bond,
 * the last two V3000's; stereo 1 wedge, 6 hash, 4 either). Ketcher's KET uses the same numbers.
 */
function bondOf(a: number, b: number, order: number, stereo: number, v3000: boolean): FBond | null {
  if (!(a >= 0) || !(b >= 0)) return null;
  const f: FBond = { a, b, order: order === 2 ? 2 : order === 3 ? 3 : order === 4 ? 1.5 : 1 };
  if (order === 9) f.dative = true;
  if (order === 10) f.hbond = true;
  // (single or double, single or aromatic, double or aromatic, any: a query, which a drawing's bond is not; kept as a single bond, and said)
  if (order >= 5 && order <= 8) f.query = true;
  // V3000 CFG: 1 up, 2 either, 3 down
  const st = v3000 ? (stereo === 1 ? 'wedge' : stereo === 3 ? 'hash' : stereo === 2 ? 'wavy' : undefined)
    : (stereo === 1 ? 'wedge' : stereo === 6 ? 'hash' : stereo === 4 ? 'wavy' : undefined);
  // (a wedge on an aromatic bond too, which this program draws and saves: stereoSense)
  if (st && (f.order === 1 || f.order === 1.5)) f.stereo = st;
  // (a double bond's "cis or trans", V2000 stereo 3 and V3000 CFG=2: drawn crossed, E or Z not known)
  if (f.order === 2 && (v3000 ? stereo === 2 : stereo === 3)) f.stereo = 'wavy';
  return f;
}

/**
 * The atomic number for a label atom with its own mass or radical (an ¹⁸O OMe): the label's first
 * element, as it was drawn, so the next save writes them on that atom again; undefined otherwise, or
 * when that first atom is a generic one (Ar, R) (review of PR #1074).
 */
function labelHeadZ(a: FAtom): number | undefined {
  if (!a.label || !(a.iso || a.rad)) return undefined;
  // (a charge inside the label, NH2+CH3, is no part of its first element)
  const z = (labelGraph(a.sym) ?? labelGraph(a.sym.replace(/[+−-](?=[A-Z(])/g, '')))?.atoms[0]?.z;
  return z && z > 0 ? z : undefined;
}

/** D and T as hydrogen isotopes. */
function fixHydrogenIsotopes(a: FAtom): void {
  if (a.sym === 'D' || a.sym === 'T') { a.iso = a.sym === 'D' ? 2 : 3; a.sym = 'H'; }
}

/** A molfile header's second line as this program writes it (molProgramLine; "Chemweave" in older files of this phase). */
const OUR_HEADER = /^.{2}Chemweav/;

/**
 * An atom given an alias (V2000 A lines, V3000's one-atom group on a "*" atom): shown as that
 * label, whatever it spells. D and T are deuterium and tritium, and an alias that is the atom's
 * own element says nothing more: those stay atoms (review F1b-R10).
 */
function aliasAtom(a: FAtom, alias: string): void {
  if (alias === 'D' || alias === 'T') { a.sym = alias; delete a.label; fixHydrogenIsotopes(a); return; }
  if (alias === a.sym && elementNumber(alias) !== undefined) return;
  if (elementNumber(a.sym) !== undefined && !a.label && !isGenericLabel(alias) && !labelGraph(alias)) a.unread = true;
  a.sym = alias;
  a.label = true;
}

/** One V3000 field of an atom or bond line (CHG=1, CFG=3, MASS=13). */
function v3Field(parts: string[], key: string): string | undefined {
  const p = parts.find((x) => x.startsWith(key + '='));
  return p?.slice(key.length + 1);
}

/** The words of a V3000 line, with its continuation lines (ending in -) joined on and quoted words kept whole. */
function v3Lines(lines: string[], from: number): { words: string[][]; end: number } {
  const words: string[][] = [];
  // (the spaces every line of this table has after "M  V30 ", taken off its continuation lines: v30Continued)
  let last = from;
  while (last < lines.length && !lines[last].startsWith('M  END') && !lines[last].startsWith('$$$$') && v30Words(lines[last]) !== 'END CTAB') last++;
  const indent = v30Indent(lines.slice(from, last));
  let i = from, cur = '';
  for (; i < lines.length; i++) {
    const l = lines[i];
    // (the next SD record: a record cut short before its M  END ends here)
    if (!l.startsWith('M  V30 ')) { if (l.startsWith('M  END') || l.startsWith('$$$$')) break; continue; }
    // (preserve leading spaces on continuation lines: a 72-column wrap right before a space puts that
    // space after "M  V30 " and the block's indent)
    const body = cur ? v30Continued(l, indent) : l.slice(7);
    // a connection table ends at END CTAB (in an RXN file the next one follows)
    if (v30Words(l) === 'END CTAB') break;
    // a line ending in "-" goes on to the next (a writer breaks lines at 80 characters), except a
    // short line whose last word is a whole value ending in "-": LABEL=Cl- as a writer that doesn't
    // quote it leaves it (review F1c-R01)
    // (spaces after the "-", which a text editor or a mail program can leave, don't stop it going on)
    const nextBody = v30Line(lines[i + 1] ?? '');
    const ended = body.trimEnd();
    if (ended.endsWith('-') && !(l.trimEnd().length < 79 && /(?:^|\s)[A-Za-z]+=[^\s"(=]+-$/.test(ended) && nextBody !== null && /^\d+\s|^END\b/.test(nextBody))) { cur += ended.slice(0, -1); continue; }
    cur += body;
    // a word runs to the next space outside quotes and brackets: ATOMS=(3 7 8) and LABEL="t Bu" are one
    // word each; a quote inside a quoted value is written twice (a bracket runs to the next ")" or
    // "(", so a line of unclosed brackets is read in one pass, not once from each of them)
    words.push(cur.match(/(?:"(?:[^"]|"")*"|\([^()]*\)|[^\s"(])+/g)?.map((w) => {
      const m = /^([^"]*?=)?"((?:[^"]|"")*)"$/.exec(w);
      return m ? (m[1] ?? '') + m[2].replace(/""/g, '"') : w;
    }) ?? []);
    cur = '';
  }
  return { words, end: i };
}

/**
 * A V3000 atom line's words with an atom list written with spaces put back together: NOT [N,O] and
 * [N, O] are split at their spaces by v3Lines, which would move the coordinates after them. A bracket
 * that is never closed is left as it is (read by its first element, as before).
 */
function atomListWords(w: string[]): string[] {
  let from = 1;
  if (/^NOT$/i.test(w[1] ?? '') && (w[2] ?? '').startsWith('[')) from = 2;
  else if (!(w[1] ?? '').startsWith('[')) return w;
  // (a list has at most a few dozen elements: a bracket closed further on than that is not this list's)
  let to = from;
  while (!w[to].includes(']') && to + 1 < w.length && to - from < 120) to++;
  if (!w[to].includes(']')) return w;
  return to === 1 ? w : [w[0], w.slice(1, to + 1).join(' '), ...w.slice(to + 1)];
}

/** An atom's mark that the label `raw` it was given was longer than cmlLabel keeps. */
const cutMark = (raw: string): { cut?: true } => (raw.length > MAX_CML_LABEL ? { cut: true } : {});

/**
 * An atom read from an atom list's element names (V2000 M  ALS and atom list block, V3000, KET):
 * a list is shown by its first element and marked (`list`), so the reading says it; a list of one is
 * just that element. A NOT list can't be shown by an element: its text stays as the atom's label. A
 * list of no elements is A, any atom.
 */
function atomListAtom(names: readonly string[], not: boolean): Pick<FAtom, 'sym' | 'label' | 'list' | 'cut'> {
  // (the label cut to MAX_CML_LABEL characters, as a CML label is: cmlLabel; a damaged file's list can
  // be any length)
  const items = names.map((t) => t.trim()).filter(Boolean);
  if (not) { const all = `NOT [${items.join(',')}]`; return { sym: cmlLabel(all), label: true, list: 'not', ...cutMark(all) }; }
  if (!items.length) return { sym: 'A', list: 'empty' };
  // (a list with an empty entry, "L,,N:", is still a list read as its first element, and said so)
  const first = cmlLabel(items[0]);
  return items.length > 1 || names.length > items.length ? { sym: first, list: true, ...cutMark(items[0]) } : { sym: first, ...cutMark(items[0]) };
}

/** A V3000 connection table starting at `from` (after the counts line). */
function v3000At(lines: string[], from: number, name?: string, keepSup = false, ours = false, allUnits = false): { mol: FMol; end: number } | null {
  const { words, end } = v3Lines(lines, from);
  const atoms: FAtom[] = [];
  const bonds: FBond[] = [];
  const index = new Map<string, number>();
  const sup: SupGroup[] = [];
  const mul: MulGroup[] = [];
  const vals = new Map<number, number>();
  const listOf = (v: string | undefined) => (v ? v.replace(/[()]/g, '').trim().split(/\s+/).slice(1) : []).map((id) => index.get(id) ?? -1).filter((k) => k >= 0);
  let block = '';
  let chiral = false;
  let counted: number[] = [];
  for (const w of words) {
    if (w[0] === 'BEGIN') { block = w[1]; continue; }
    if (w[0] === 'END') { block = ''; continue; }
    // COUNTS na nb nsg n3d chiral
    if (w[0] === 'COUNTS') { chiral = w[5] === '1'; counted = [parseInt(w[1], 10), parseInt(w[2], 10)]; continue; }
    if (block === 'COLLECTION') {
      // enhanced stereo (BIOVIA CTfile V3000 collections): MDLV30/STEABS, STERACn (and), STERELn (or)
      const m = /^MDLV30\/STE(ABS|RAC|REL)(\d*)$/.exec(w[0] ?? '');
      if (!m) continue;
      const enh: EnhancedStereo = m[1] === 'ABS' ? { type: 'abs' } : { type: m[1] === 'RAC' ? 'and' : 'or', group: parseInt(m[2], 10) || 1 };
      for (const k of listOf(v3Field(w.slice(1), 'ATOMS'))) atoms[k].enh = enh;
      continue;
    }
    if (block === 'ATOM') {
      // (an atom list written with spaces, NOT [N,O] or [N, O], is one word here, so the coordinates after it stay in place)
      const aw = atomListWords(w);
      const [idx, sym, x, y] = aw;
      // an atom list ([C,N]) is shown by its first element, and said (a list of one is just that element);
      // a NOT list can't be: the text stays as the atom's label; R# is an R group
      const lm = /^(NOT\s*)?\[([^\]]*)\]?$/i.exec(sym?.trim() ?? '');
      const got = lm ? atomListAtom(lm[2].split(','), !!lm[1]) : { sym };
      const a: FAtom = { ...got, x: parseFloat(x) || 0, y: parseFloat(y) || 0 };
      const s = a.sym;
      const rest = aw.slice(6);
      const chg = parseInt(v3Field(rest, 'CHG') ?? '', 10), mass = parseInt(v3Field(rest, 'MASS') ?? '', 10), rad = parseInt(v3Field(rest, 'RAD') ?? '', 10);
      const map = parseInt(aw[5] ?? '', 10);
      // (what a query asks of the atom, 0 for nothing; BIOVIA CTfile Formats 2020, V3000 atom block)
      if (rest.some((t) => /^(SUBST|UNSAT|RBCNT|HCOUNT|STBOX)=-?[1-9]\d*$/.test(t))) a.query = true;
      if (chg) a.charge = chg;
      if (mass > 0) a.iso = mass;
      if (rad > 0) a.rad = rad;
      if (map > 0) a.map = map;
      // VAL=: the valence, -1 for none
      const val = parseInt(v3Field(rest, 'VAL') ?? '', 10);
      if (val === -1 || val > 0) vals.set(atoms.length, Math.max(0, val));
      const rg = v3Field(rest, 'RGROUPS');
      if (s === 'R#' && rg) { const n = /\(\d+\s+(\d+)/.exec(rg)?.[1]; a.sym = n ? 'R' + n : 'R'; }
      fixHydrogenIsotopes(a);
      index.set(idx, atoms.length);
      atoms.push(a);
    } else if (block === 'BOND') {
      const [, type, a1, a2] = w;
      const b = bondOf(index.get(a1) ?? -1, index.get(a2) ?? -1, parseInt(type, 10), parseInt(v3Field(w.slice(4), 'CFG') ?? '0', 10), true);
      if (b && ['1', '2'].includes(v3Field(w.slice(4), 'TOPO') ?? '')) b.topo = true;
      // (a multicentre bond: ENDPTS=(n a1 … an) ATTACH=ALL or ANY)
      const ends = listOf(v3Field(w.slice(4), 'ENDPTS'));
      const how = v3Field(w.slice(4), 'ATTACH')?.toUpperCase();
      if (b && ends.length >= 2 && (how === 'ALL' || how === 'ANY')) {
        b.endpts = ends;
        b.attach = how === 'ALL' ? 'all' : 'any';
      }
      if (b) bonds.push(b);
    } else if (block === 'SGROUP') {
      if (w[1] === 'MUL' || w[1] === 'SRU') {
        const rest = w.slice(3);
        const brackets = rest.filter((x) => x.startsWith('BRKXYZ=')).map((x) => x.slice(7).replace(/[()]/g, '').trim().split(/\s+/).slice(1).map(Number))
          .filter((v) => v.length >= 5 && v.every(bracketPlace)).map((v) => [v[0], v[1], v[3], v[4]] as [number, number, number, number]);
        const mult = v3Field(rest, 'MULT') ?? '';
        mul.push({ kind: w[1], atoms: listOf(v3Field(rest, 'ATOMS')), parents: listOf(v3Field(rest, 'PATOMS')), mult: /^\d+$/.test(mult) ? Number(mult) : 0,
          label: w[1] === 'MUL' ? mult : (v3Field(rest, 'LABEL') ?? '').replace(/^"(.*)"$/, '$1').replace(/""/g, '"'), brackets, ...(v3Field(rest, 'BRKTYP') === 'PAREN' ? { round: true } : {}), ...(otherWay(v3Field(rest, 'CONNECT')) ? { otherWay: true } : {}) });
        continue;
      }
      if (w[1] !== 'SUP') continue;
      // (ESTATE=E: shown expanded, its atoms stay)
      sup.push({ atoms: listOf(v3Field(w.slice(3), 'ATOMS')), label: v3Field(w.slice(3), 'LABEL') ?? '', ...(v3Field(w.slice(3), 'ESTATE') === 'E' ? { expanded: true } : {}) });
    }
  }
  // (a record cut short inside its atom or bond block, with no END ATOM or END BOND: no structure)
  if (block === 'ATOM' || block === 'BOND') return null;
  // (or cut between its blocks: fewer atoms or bond lines than its COUNTS line says)
  let bondLines = 0, blk = '';
  for (const w of words) { if (w[0] === 'BEGIN' || w[0] === 'END') blk = w[0] === 'BEGIN' ? w[1] : ''; else if (blk === 'BOND') bondLines++; }
  if (atoms.length < (counted[0] || 0) || bondLines < (counted[1] || 0)) return null;
  notHydrogenPoints(atoms, bonds);
  hFromValence(atoms, bonds, vals);
  const mol: FMol = { atoms, bonds, ...(name ? { name } : {}), ...(chiral ? { chiral } : {}), ...(ours && !chiral ? { absAsFlags: true } : {}) };
  // (stopped at the next record's $$$$, not an M  END: that line is the record's end, not skipped)
  const shown = !keepSup && ours && mul.length ? shownUnits(mol, sup, mul, allUnits) : { mol, sup };
  return { mol: keepSup ? { ...withSup(mol, sup), ...keptUnits(mul) } : !ours && mul.length ? othersUnits(mol, sup, mul) : contract(shown.mol, shown.sup, ours), end: lines[end]?.startsWith('$$$$') ? end : end + 1 };
}

/** Whether a file's connectivity of a repeat unit is head-to-head (HH) or either (EU), not head-to-tail. */
const otherWay = (v: unknown): boolean => typeof v === 'string' && /^(?:hh|eu)$/i.test(v.trim());

/**
 * Another program's molfile with its polymer repeat units (SRU S-groups) given brackets here, as a
 * Marvin or Ketcher file's are: read without them, CH3-[CH2CH2]n-CH3 would be butane. Its multiple
 * groups list every unit's atoms, so they stay the whole molecule they are.
 */
function othersUnits(mol: FMol, sup: SupGroup[], mul: MulGroup[]): FMol {
  const all = mul.filter((g) => g.kind === 'SRU' && g.atoms.length).map((g): RepeatUnit => ({ atoms: g.atoms, label: g.label, ...(g.otherWay ? { otherWay: true } : {}) }));
  if (!all.length) return contract(mol, sup);
  const units = all.slice(0, MAX_REPEAT_UNITS), over = all.length - units.length;
  const read = contract({ ...mol, units, ...(over ? { unitsLeft: over } : {}) }, clearOfUnits(sup, units));
  placeRepeatUnits({ mols: [read], arrows: [], pluses: [], texts: [], unit: 1.5 });
  return read;
}

/** The repeat units a drawing's own molfile holds, not drawn out (repeatsToWrite), for a writer whose file keeps them. */
function keptUnits(mul: MulGroup[]): Pick<FMol, 'units' | 'groups'> {
  const units = mul.filter((g) => g.kind === 'SRU' && g.atoms.length).map((g): RepeatUnit => ({ atoms: g.atoms, label: g.label, ...(g.otherWay ? { otherWay: true } : {}), ...(repeatCount(g.label) !== null ? { multiple: true } : {}) }));
  return { ...(units.length ? { units } : {}), ...(mul.length ? { groups: mul } : {}) };
}

/**
 * A multicentre bond's point, a "*" in the CTfile Formats, which RDKit writes (the * of a CXSMILES m:
 * field, or a SMILES's) as the query "any atom but hydrogen", NOT [H]: read as the point it is, not a
 * query atom. One end only, and only when the bond has no "*" already: the other end is then a query
 * atom of the file's own, and stays one. With both ends NOT [H], the one with no other bond.
 */
function notHydrogenPoints(atoms: FAtom[], bonds: FBond[]): void {
  let degree: number[] | null = null;
  for (const b of bonds) {
    if (!b.endpts?.length) continue;
    const ends = [b.a, b.b].filter((k) => atoms[k] && !b.endpts!.includes(k));
    if (ends.some((k) => atoms[k].sym === '*')) continue;
    const not = ends.filter((k) => atoms[k].list === 'not' && atoms[k].sym.replace(/\s+/g, '') === 'NOT[H]');
    if (!not.length) continue;
    if (not.length > 1 && !degree) { degree = atoms.map(() => 0); for (const x of bonds) { degree[x.a]++; degree[x.b]++; } }
    const e = atoms[not.find((k) => degree?.[k] === 1) ?? not[0]];
    e.sym = '*';
    delete e.label;
    delete e.list;
  }
}

/** A superatom S-group as read: its atoms, label, and whether the file shows it expanded. */
interface SupGroup { atoms: number[]; label: string; expanded?: boolean }

/** Whether a number can be a bracket's place: what a molfile's ten-character coordinate holds (one far outside it would move the structure out of reach). */
const bracketPlace = (v: number): boolean => Math.abs(v) < 1e5;

/**
 * A repeat group as read: a multiple group (MUL) with all its units' atoms, the shown unit's and
 * the count, or a structural repeat unit (SRU) with its atoms and label; its brackets and whether
 * they are round.
 */
type MulGroup = MRepeat;

/**
 * A repeat group's brackets moved back with its atoms, each given where the file has it and where it
 * is drawn (shownUnits moves what is beyond a group drawn out back beside the shown unit): each
 * bracket goes with the atom nearest it. Files written before the brackets moved along with their
 * atoms have them where they were drawn already: those stay. Which it is, is told by where they are round the unit's own atoms and
 * no other (`others`, those outside it by both places), or, where that is so of both or neither, by which place is nearer their middle.
 */
function bracketsBack(brackets: [number, number, number, number][], atoms: (readonly [FAtom, FAtom])[], others: { file: readonly FAtom[]; now: readonly FAtom[] }): [number, number, number, number][] {
  const mids = brackets.map(([x1, y1, x2, y2]) => ({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 }));
  const middle = (ps: { x: number; y: number }[]) => ({ x: (minOf(ps.map((p) => p.x)) + maxOf(ps.map((p) => p.x))) / 2, y: (minOf(ps.map((p) => p.y)) + maxOf(ps.map((p) => p.y))) / 2 });
  const way = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y);
  // (a pair drawn as one shape: the middle of its region, whose other side is 0.6 of its length along its lips, as polymer.ts has it)
  const m = brackets.length === 1 ? { x: mids[0].x + 0.3 * (brackets[0][3] - brackets[0][1]), y: mids[0].y - 0.3 * (brackets[0][2] - brackets[0][0]) } : middle(mids);
  /** Is a place between the two brackets, and no further along them than they are long? */
  const between = (a: { x: number; y: number }) => {
    const [p, q] = mids, dx = q.x - p.x, dy = q.y - p.y, l = dx * dx + dy * dy;
    const t = ((a.x - p.x) * dx + (a.y - p.y) * dy) / l, off = Math.abs((a.x - p.x) * dy - (a.y - p.y) * dx) / Math.sqrt(l);
    return t > 0 && t < 1 && off <= maxOf(brackets.map(([x1, y1, x2, y2]) => Math.hypot(x2 - x1, y2 - y1))) / 2;
  };
  const round = (own: readonly FAtom[], rest: readonly FAtom[]) => mids.length > 1 && way(mids[0], mids[1]) > 0 && own.every(between) && !rest.some(between);
  const drawn = round(atoms.map(([, now]) => now), others.now), moved = round(atoms.map(([file]) => file), others.file);
  if (drawn !== moved ? drawn : way(m, middle(atoms.map(([, now]) => now))) <= way(m, middle(atoms.map(([file]) => file)))) return brackets;
  return brackets.map(([x1, y1, x2, y2], i) => {
    const [file, now] = atoms.reduce((p, q) => (way(q[0], mids[i]) < way(p[0], mids[i]) ? q : p));
    const dx = now.x - file.x, dy = now.y - file.y;
    return [x1 + dx, y1 + dy, x2 + dx, y2 + dy];
  });
}

/**
 * A molecule written here with its repeat groups' brackets (MolfileOptions.repeats) read back as
 * drawn: a structural repeat unit's brackets and label, and a multiple group's (a numbered group
 * drawn out) shown unit and brackets, the copies left out, and a bond from a copy to the rest of the
 * molecule (a chain's far end) put back on the atom it copies. Only as this program writes them:
 * every unit's atoms in the same order as the shown one's, each the same element. Any other is read
 * as written, every atom kept (the whole molecule, no brackets), and so is every multiple group with
 * `allUnits`: the file holds the whole molecule.
 */
function shownUnits(mol: FMol, sup: SupGroup[], mul: MulGroup[], allUnits = false): { mol: FMol; sup: SupGroup[] } {
  const parentOf = new Map<number, number>();
  // (the atoms shown for a group read so far: never a copy in another)
  const shownAtoms = new Set<number>();
  const repeats: NonNullable<FMol['repeats']> = [];
  // (the atoms each one's brackets are round in the file: a multiple group's are round the shown unit)
  const repeatAtoms: number[][] = [];
  for (const g of mul) {
    if (g.kind === 'SRU') {
      if (g.label && g.atoms.length && g.atoms.every((k) => mol.atoms[k]) && g.brackets.length >= 1 && g.brackets.length <= 2) {
        repeats.push({ brackets: g.brackets, label: g.label, ...(g.round ? { round: true } : {}), ...(g.otherWay ? { otherWay: true } : {}) });
        repeatAtoms.push(g.atoms);
      }
      continue;
    }
    if (allUnits) continue;
    const n = g.parents.length;
    const ok = n > 0 && g.mult >= 1 && g.atoms.length === n * g.mult && g.brackets.length >= 1 && g.brackets.length <= 2
      && g.parents.every((k, j) => g.atoms[j] === k)
      && g.atoms.every((k, j) => mol.atoms[k] && mol.atoms[g.atoms[j % n]].sym === mol.atoms[k].sym && !parentOf.has(k) && (j < n || !shownAtoms.has(k)))
      // (each atom once: a list naming one twice would make a shown atom a copy of itself)
      && new Set(g.atoms).size === g.atoms.length;
    if (!ok) continue;
    for (let j = n; j < g.atoms.length; j++) parentOf.set(g.atoms[j], g.atoms[j % n]);
    for (let j = 0; j < n; j++) shownAtoms.add(g.atoms[j]);
    repeats.push({ brackets: g.brackets, label: String(g.mult), ...(g.round ? { round: true } : {}) });
    repeatAtoms.push(g.parents);
  }
  if (!parentOf.size) return { mol: repeats.length ? { ...mol, repeats } : mol, sup };
  const renum = new Map<number, number>();
  const atoms: FAtom[] = [];
  mol.atoms.forEach((a, i) => { if (!parentOf.has(i)) { renum.set(i, atoms.length); atoms.push(a); } });
  const joined = new Set<string>();
  const bonds: FBond[] = [];
  const farEnds: { bond: number; from: number; units: Set<number>; by: { x: number; y: number } }[] = [];
  const key = (p: number, q: number) => (p < q ? `${p},${q}` : `${q},${p}`);
  // (a multicentre bond's atoms, H2 on a metal, by their new numbers too: a copy's are the shown unit's)
  const ends = (b: FBond) => (b.endpts ? { endpts: [...new Set(b.endpts.map((k) => renum.get(parentOf.get(k) ?? k)).filter((k): k is number => k !== undefined))] } : {});
  for (const b of mol.bonds) if (!parentOf.has(b.a) && !parentOf.has(b.b)) joined.add(key(b.a, b.b));
  for (const b of mol.bonds) {
    const ca = parentOf.has(b.a), cb = parentOf.has(b.b);
    if (!ca && !cb) { bonds.push({ ...b, a: renum.get(b.a)!, b: renum.get(b.b)!, ...ends(b) }); continue; }
    // (a copy joined to another copy or to the shown unit: the units' own bonds, left out; a copy
    // joined to the rest: that bond is the shown unit's, unless it has it already, as each unit of a
    // pendant group or a chelate is joined to the same atom)
    // (or, of two groups side by side, the copy each ends in: the bond between their shown units)
    if (mol.atoms[b.a] === undefined || mol.atoms[b.b] === undefined) continue;
    const a = parentOf.get(b.a) ?? b.a, c = parentOf.get(b.b) ?? b.b;
    if (joined.has(key(a, c))) continue;
    // (an atom of the shown unit itself: a bond between units)
    if (mul.some((g) => g.parents.includes(a) && g.parents.includes(c))) continue;
    joined.add(key(a, c));
    bonds.push({ ...b, a: renum.get(a)!, b: renum.get(c)!, ...ends(b) });
    for (const [copy, parent, other] of [...(ca ? [[b.a, a, c]] : []), ...(cb ? [[b.b, c, a]] : [])]) {
      const group = mul.find((g) => g.kind === 'MUL' && g.parents.includes(parent) && g.atoms.includes(copy));
      if (group) farEnds.push({ bond: bonds.length - 1, from: renum.get(other)!, units: new Set(group.parents.map((k) => renum.get(k)!)), by: { x: mol.atoms[copy].x - mol.atoms[parent].x, y: mol.atoms[copy].y - mol.atoms[parent].y } });
    }
  }
  // (the rest of the structure beyond a chain's far bracket, moved along with the last unit when it
  // was written (polymer.ts farSideAlong), moved back by the same rule: the drawing as drawn)
  const at = farEnds.length ? bondsByAtom(bonds) : null;
  for (const f of farEnds) {
    const seen = new Set<number>([f.from]);
    const todo = [f.from];
    let touches = 0;
    while (todo.length) {
      const k = todo.pop()!;
      for (const i of at!.get(k) ?? []) {
        if (i === f.bond) continue;
        const b = bonds[i], o = b.a === k ? b.b : b.a;
        if (f.units.has(o)) { if (!b.hbond) touches++; continue; }
        if (!seen.has(o)) { seen.add(o); todo.push(o); }
      }
    }
    if (touches) continue;
    for (const k of seen) atoms[k] = { ...atoms[k], x: atoms[k].x - f.by.x, y: atoms[k].y - f.by.y };
  }
  if (farEnds.length) keepFoldedMarks(mol, atoms, bonds, (k) => renum.get(parentOf.get(k) ?? k)!, renum, farEnds.map((f) => f.bond));
  if (farEnds.length) repeats.forEach((r, i) => { 
    const own = new Set(repeatAtoms[i]), shown = new Set([...own].map((k) => renum.get(parentOf.get(k) ?? k)!));
    r.brackets = bracketsBack(r.brackets, [...own].map((k) => [mol.atoms[k], atoms[renum.get(parentOf.get(k) ?? k)!]]), { file: mol.atoms.filter((_, k) => !own.has(k)), now: atoms.filter((_, k) => !shown.has(k)) });
  });
  const kept = sup.filter((g) => !g.atoms.some((k) => parentOf.has(k))).map((g) => ({ ...g, atoms: g.atoms.map((k) => renum.get(k) ?? -1) }));
  return { mol: { ...mol, atoms, bonds, repeats }, sup: kept };
}

/**
 * The wedges at both ends of each bond that a group's last unit had (`far`), now the shown unit's: they say what the file's do, where
 * the atom at the other end stands (the file's were drawn for the last unit's place: a wedge there can read the other way round here).
 */
function keepFoldedMarks(mol: FMol, atoms: FAtom[], bonds: FBond[], shown: (k: number) => number, renum: ReadonlyMap<number, number>, far: number[]): void {
  const file = bondsByAtom(mol.bonds), here = bondsByAtom(bonds), old = new Map([...renum].map(([was, now]) => [now, was]));
  const look = (b: FBond): BondDisplay => (b.stereo === 'wedge' ? 'wedge' : b.stereo === 'hash' ? 'hashWedge' : b.stereo === 'wavy' ? 'wavy' : 'solid');
  const round = (all: FMol['atoms'], c: number, on: { b: FBond; o: number }[]): Round => ({ x: all[c].x, y: all[c].y, to: on.map(({ b, o }) => ({ x: all[o].x, y: all[o].y, order: b.order, display: look(b), own: b.a === c })) });
  for (const c of new Set(far.flatMap((i) => [bonds[i].a, bonds[i].b]))) {
    const own = (list: FBond[], by: ReadonlyMap<number, number[]>, k: number) => (by.get(k) ?? []).map((i) => ({ i, b: list[i], o: list[i].a === k ? list[i].b : list[i].a })).filter(({ b }) => !b.hbond && !b.dative && !b.endpts);
    const now = own(bonds, here, c), k = old.get(c)!, was = own(mol.bonds, file, k);
    // (each bond in the file by the atom shown for its other end; one into the next unit is the far bond here)
    // (the atom itself first, wherever its bond stands in the file: the one in the next unit is shown by the same atom)
    const left = [...was], take = (at: number) => (at < 0 ? null : left.splice(at, 1)[0]);
    const same = now.map(({ o }) => take(left.findIndex((w) => w.o === old.get(o)))), match = now.map(({ o }, j) => same[j] ?? take(left.findIndex((w) => shown(w.o) === o)));
    if (match.filter((m) => !m).length !== left.length || left.length > 1) continue;
    const kept = marksKept(round(mol.atoms, k, match.map((m) => m ?? left[0])), round(atoms, c, now));
    kept?.forEach(({ display, own: mine }, j) => {
      const { i, b } = now[j];
      if (display === look(b) && mine === (b.a === c)) return;
      const { stereo: _was, ...rest } = b;
      const turned = mine === (b.a === c) ? rest : { ...rest, a: b.b, b: b.a, ...(b.atB !== undefined ? { atA: b.atB } : {}), ...(b.atA !== undefined ? { atB: b.atA } : {}) };
      if (turned !== rest) { if (b.atB === undefined) delete turned.atA; if (b.atA === undefined) delete turned.atB; }
      bonds[i] = { ...turned, ...(display === 'solid' ? {} : { stereo: display === 'wedge' ? 'wedge' : display === 'hashWedge' ? 'hash' : 'wavy' }) };
    });
  }
}

/** A molecule with its superatom groups kept as they are (atoms written out), the atom bonded to the rest first in each. */
function withSup(mol: FMol, groups: SupGroup[]): FMol {
  const valid = (g: SupGroup) => g.atoms.length > 0 && g.atoms.every((k) => Number.isInteger(k) && k >= 0 && k < mol.atoms.length);
  // (a one-atom group on a "*" atom is V3000's alias: the atom is that label)
  const alias = (g: SupGroup) => g.label && valid(g) && g.atoms.length === 1 && mol.atoms[g.atoms[0]]?.sym === '*';
  // (found before any is given its label, which is no longer "*")
  const aliases = new Set(groups.filter(alias));
  for (const g of aliases) { const a = { ...mol.atoms[g.atoms[0]] }; aliasAtom(a, g.label); mol.atoms[g.atoms[0]] = a; }
  // (each group's bonds found through its atoms', not by going through every bond per group)
  const byAtom = bondsByAtom(mol.bonds);
  const sup = groups.filter((g) => g.label && valid(g) && !aliases.has(g)).map((g) => {
    const inG = new Set(g.atoms);
    const head = bondsAt(mol.bonds, byAtom, inG).find((b) => inG.has(b.a) !== inG.has(b.b));
    const h = head ? (inG.has(head.a) ? head.a : head.b) : g.atoms[0];
    return { atoms: [h, ...g.atoms.filter((k) => k !== h)], label: g.label };
  });
  return sup.length ? { ...mol, sup } : mol;
}

/**
 * Superatom groups (ChemDraw and others write OMe, Boc and so on out as atoms and mark them as an
 * abbreviation) put back as one atom with the label, where the group joins the rest by one bond
 * and the label stands for those very atoms here (review F1-R04): a group the file shows expanded,
 * or one whose label this program would read as other atoms (a vendor's "Linker-A", a residue it
 * has no table entry for), keeps its atoms, so its formula and mass stay known. A one-atom group on
 * a "*" atom is how V3000 carries an alias: it becomes that label. The label atom is marked as a
 * label, so a group spelling an element (Ts, Ac, Pr, Np) stays the group (F1-R01). `placed`: the
 * places of a group's atoms are the file's drawing (not a Ketcher file's, which doesn't say whether
 * it was written here, where a label's atoms are laid out with no cis or trans meant).
 */
function contract(mol: FMol, groups: SupGroup[], ours = false, placed = true): FMol {
  const drop = new Set<number>();
  // (each atom put into a label: the label's atom, for a multicentre bond's ends)
  const headOf = new Map<number, number>();
  // (the second atom of an N2 or O2 between two atoms: its bond to the rest goes to the label's atom)
  const moved = new Map<number, number>();
  // (each group's bonds found through the atoms', not by going through every bond of the molecule
  // for each group: a file of many groups is read in linear time; found while checking Chemweave #979, coordinators #659)
  const byAtom = bondsByAtom(mol.bonds);
  for (const g of groups) {
    if (!g.label || !g.atoms.length || g.expanded) continue;
    // a one-atom group on a "*" (or R#, A, Q, X) atom is an alias, bonded or not (review F1b-R03)
    if (g.atoms.length === 1 && /^(\*|R#?|A|Q|X)$/.test(mol.atoms[g.atoms[0]]?.sym ?? '')) {
      const a = { ...mol.atoms[g.atoms[0]] };
      aliasAtom(a, g.label);
      mol.atoms[g.atoms[0]] = a;
      continue;
    }
    // D or T over a hydrogen atom (written so before review F1c-R02): the atom with its mass is already the label
    if (g.atoms.length === 1 && (g.label === 'D' || g.label === 'T') && mol.atoms[g.atoms[0]]?.sym === 'H') {
      const a = { ...mol.atoms[g.atoms[0]] };
      aliasAtom(a, g.label);
      mol.atoms[g.atoms[0]] = a;
      continue;
    }
    const inG = new Set(g.atoms);
    const near = bondsAt(mol.bonds, byAtom, inG);
    const crossing = near.filter((b) => inG.has(b.a) !== inG.has(b.b));
    // (a label bonded twice, as this app writes one in a chain, has both bonds on its first atom)
    const heads = new Set(crossing.map((b) => (inG.has(b.a) ? b.a : b.b)));
    if (heads.size > 1) {
      // (but an N2 or O2 between two atoms, a bond on each of its atoms: the label with both bonds, as
      // it is written; diatomicBridge)
      const [p, q] = g.atoms, a = mol.atoms[p], b = mol.atoms[q];
      const inside = near.filter((x) => inG.has(x.a) && inG.has(x.b));
      const plain = (x: FAtom | undefined) => !!x && x.sym === g.label[0] && !x.label && !x.charge && !x.iso && !x.rad && !x.enh && !x.map && !x.hCount && !x.list && !x.query;
      const metals = crossing.filter((x) => isMetal(elementNumber(mol.atoms[inG.has(x.a) ? x.b : x.a].sym) ?? 0)).length;
      if (g.atoms.length === 2 && plain(a) && plain(b) && crossing.length === 2 && inside.length === 1 && !inside[0].query && !inside[0].topo && !inside[0].dative && !inside[0].hbond && metals < 2
        // (not an azo group drawn cis or trans, which the label couldn't say)
        && !(inside[0].order === 2 && crossing[0].order === 1 && inside[0].stereo !== 'wavy')
        && crossing.every((x) => !x.dative && !x.hbond && x.order === crossing[0].order) && bridgeOrder(g.label, crossing[0].order) === inside[0].order) {
        mol.atoms[p] = { sym: g.label, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, label: true };
        drop.add(q);
        headOf.set(p, p);
        headOf.set(q, p);
        moved.set(q, p);
      } else {
        // (a chain or other group with a bond at each end, (CH2)2 or CONH, as the writer here writes it; labelBridge)
        // (not one on a double bond laid out cis or trans, as below: CHCH2 couldn't say which)
        const link = !ours && placed && crossing.some((b) => b.order === 2 && ezAcross(mol, byAtom, b)) ? null : linkedAsWritten(g.label, mol, g.atoms, inside, crossing, inG);
        if (link) {
          const u = mol.atoms[link.left], v = mol.atoms[link.right];
          mol.atoms[p] = { sym: g.label, x: (u.x + v.x) / 2, y: (u.y + v.y) / 2, label: true };
          for (const k of g.atoms) { headOf.set(k, p); if (k !== p) { drop.add(k); moved.set(k, p); } }
          // (the bond at the right end says so, where the ends differ: by the page alone it could be read the other way round)
          if (link.differ) { const x = link.last, i = bondIndicesAt(byAtom, g.atoms).find((k) => mol.bonds[k] === x)!, ch = g.label.length - 1; mol.bonds[i] = inG.has(x.a) ? { ...x, atA: ch } : { ...x, atB: ch }; }
        } else {
          const at = bridgingCarboxylate(g.label, mol, g.atoms, crossing, near, inG);
          if (at !== null) {
            // (its lines plain again, as they were drawn: which one is the pair is worked out, not kept)
            const minus = g.atoms.reduce((t, k) => t + (mol.atoms[k].charge ?? 0), 0), was = mol.atoms[at];
            mol.atoms[at] = { sym: g.label, x: was.x, y: was.y, label: true, ...(minus ? { charge: minus } : {}), ...(was.map ? { map: was.map } : {}) };
            for (const i of bondIndicesAt(byAtom, g.atoms)) if (crossing.includes(mol.bonds[i])) { const { dative: _, ...plainLine } = mol.bonds[i]; mol.bonds[i] = plainLine; }
            for (const k of g.atoms) { headOf.set(k, at); if (k !== at) { drop.add(k); moved.set(k, at); } }
          }
        }
      }
      continue;
    }
    // (another program's group on a double bond laid out cis or trans, CHMe, or marked as either: the label couldn't say which)
    if (!ours && placed && crossing.some((b) => b.order === 2 && ezAcross(mol, byAtom, b))) continue;
    const head = crossing.length ? [...heads][0] : g.atoms[0];
    const outside = crossing.map((b) => mol.atoms[b.a === head ? b.b : b.a]);
    const was = mol.atoms[head];
    // (an M  SAL naming an atom the file doesn't have: no group; review of PR #1074)
    if (!was || g.atoms.some((k) => !mol.atoms[k])) continue;
    const headOpt = crossing.length && !onlyToMetal(mol.atoms, g.atoms, head, crossing) ? head : undefined;
    // (a label written here with the drawn atom's own isotope or radical, a ¹⁸O OMe, has them on its
    // first atom, which the label's text doesn't say: matched without them, and given back below. Null:
    // not this label. The head swapped for its bare copy and put back, not the whole atom list copied
    // for each group: linear, as bondsByAtom keeps the rest; review of PR #1074)
    const matched = (rd: MiniGraph, e: number): Pick<FAtom, 'iso' | 'rad'> | null => {
      if (sameAsLabel(g.label, rd, mol, g.atoms, e, headOpt, near)) return {};
      if (!ours || !(was.iso || was.rad) || rd.atoms[0]?.iso) return null;
      const bare: FAtom = { ...was };
      delete bare.iso;
      delete bare.rad;
      mol.atoms[head] = bare;
      let same = false;
      try { same = sameAsLabel(g.label, rd, mol, g.atoms, e, headOpt, near); } finally { mol.atoms[head] = was; }
      return same ? { ...(was.iso ? { iso: was.iso } : {}), ...(was.rad ? { rad: was.rad } : {}) } : null;
    };
    // (the valence counted with a dative join as a single bond, as written here, or without it, CO2 on
    // a metal: whichever reads the group as the label, with or without the head's isotope or radical;
    // coordinators #1078)
    // (an N2 or O2 label either way: another program's N–N or O–O group so labelled is its label as
    // before, and N≡N or O=O is the label as the writer here writes it; labelsBothWays)
    const ownExt = labelValence(crossing);
    const singleToo = labelsBothWays(g.label, ours, crossing);
    let ext = singleToo ? labelValence(crossing, false) : ownExt;
    let reading = singleToo ? labelAsWritten(g.label, ext, outside) : null;
    let carried = reading ? matched(reading, ext) : null;
    // (OPO3 with its 2−, or a lone MnO4 with a −, whose atoms are not those of the label without its charge)
    const total = g.atoms.reduce((t, k) => t + (mol.atoms[k]?.charge ?? 0), 0);
    const ion = carried ? null : ionAsWritten(g.label, total, ownExt, crossing.length > 0), asIon = ion && matched(ion, ownExt);
    if (ion && asIon) { ext = ownExt; reading = ion; carried = asIon; }
    else if (ownExt !== ext && !carried || !singleToo) {
      const own = labelAsWritten(g.label, ownExt, outside, true);
      const c = own ? matched(own, ownExt) : null;
      if (own && c) { ext = ownExt; reading = own; carried = c; }
    }
    // (a solvent or reagent on a hydrogen or ionic bond, met by the atom that takes it, the O of CH3OH: contactAtom)
    // (only where a file written again has it at that atom too: a listed compound's or cation's, and no atom map, which goes on the label's first atom)
    // (one at another atom, the methyl of CH3CN or the OH of AcOH, is kept there by its letter; with none that says it, the group stays drawn out)
    let letter: number | null = null;
    if ((!was.map || carried) && crossing.length && crossing.every((b) => b.hbond || b.look === 'ionic') && (isListedCation(g.label) || takesContact({ label: g.label, charge: 0, isotope: 0, radical: undefined }))) {
      const lone = readSpecies(g.label, { fragments: true }), whole = lone && !lone.expected && !lone.drawn && lone.graph.atoms.length <= MAX_LABEL_ATOMS ? lone.graph : null;
      const usual = whole ? contactAtom(g.label, whole) : 0, met = (k: number) => { const turned = k ? startingAt(whole!, k) : whole!, c = matched(turned, 0); return c && { turned, c }; };
      let got = whole && (usual || carried) ? met(usual) : null;
      if (whole && !got) for (let i = 1; !got && i < g.label.length; i++) { // bounded: by the letters of a listed compound's label
        const k = contactAtom(g.label, whole, i);
        if (k !== usual && (got = met(k))) letter = i;
      }
      if (usual && carried && !got) continue;
      if (got) letter ??= 0;
      if (got && !carried) { ext = 0; reading = got.turned; carried = got.c; }
    }
    // Old files written here can use a one-atom group as an alias with an unreadable label.
    if (!reading && (!ours || g.atoms.length !== 1)) continue;
    if (reading && !carried) continue;
    // the group's charge less what the label's text says (PPh3 with +, CO2 with −; review F1d-R02)
    const own = asIon ? 0 : reading?.atoms.reduce((t, a) => t + a.charge, 0) ?? 0;
    const charge = total - own;
    for (const k of g.atoms) headOf.set(k, head);
    // (a label written here with its one bond on a later atom, the N of HOCH2CH2NH2 on Pt: the bond meets that
    // atom's character, as it was drawn, or the label would be joined by its first atom, the O. By the file's own order
    // of the atoms, the label's: an SD or RXN file's group lists the one bonded outside first)
    const later = ours && crossing.length === 1 ? g.atoms.filter((k) => k < head).length : 0;
    if (later > 0 && letter === null) {
      const [b] = crossing, at = joinCharacter(g.label, later, b, isMetal(elementNumber(mol.atoms[b.a === head ? b.b : b.a].sym) ?? 0));
      if (at) b[b.a === head ? 'atA' : 'atB'] = at;
    }
    if (letter) for (const b of crossing) b[b.a === head ? 'atA' : 'atB'] ??= letter;
    const centres = reading?.atoms.some((a) => a.chiral) ? near.filter((b) => inG.has(b.a) && hasWedge(b)) : [];
    const inner = centres.length ? { inner: centres.every((b) => mol.atoms[b.a].enh?.type === 'abs') ? 'abs' as const : 'unmarked' as const } : {};
    mol.atoms[head] = { sym: g.label, x: was.x, y: was.y, label: true, ...inner, ...(charge ? { charge } : {}), ...carried, ...(was.map ? { map: was.map } : {}), ...(was.enh ? { enh: was.enh } : {}) };
    for (const k of g.atoms) if (k !== head) drop.add(k);
  }
  if (!drop.size) return mol;
  // (a ring or chain mark on a bond inside a label is left out with the bond: counted for the note)
  const topoLeft = (mol.topoLeft ?? 0) + mol.bonds.filter((b) => b.topo && (drop.has(b.a) || drop.has(b.b)) && (headOf.get(b.a) ?? b.a) === (headOf.get(b.b) ?? b.b)).length;
  const renum = new Map<number, number>();
  const atoms: FAtom[] = [];
  mol.atoms.forEach((a, i) => { if (!drop.has(i)) { renum.set(i, atoms.length); atoms.push(a); } });
  for (const [q, p] of moved) renum.set(q, renum.get(p)!);
  const bonds = mol.bonds.filter((b) => renum.has(b.a) && renum.has(b.b) && renum.get(b.a) !== renum.get(b.b)).map((b) => ({ ...b, a: renum.get(b.a)!, b: renum.get(b.b)!,
    ...(b.endpts ? { endpts: [...new Set(b.endpts.map((k) => renum.get(k) ?? renum.get(headOf.get(k) ?? -1)).filter((k): k is number => k !== undefined))] } : {}) }));
  const units = mol.units?.map((u) => ({ ...u, atoms: [...new Set(u.atoms.map((k) => renum.get(k) ?? renum.get(headOf.get(k) ?? -1) ?? -1))] }));
  const depths = mol.depths?.filter((_, i) => !drop.has(i));
  return { ...mol, atoms, bonds, ...(units ? { units } : {}), ...(depths ? { depths } : {}), ...(topoLeft ? { topoLeft } : {}) };
}

/** Is a molecule's double bond one that has E and Z, and laid out as one of them or marked as either? Two like atoms with nothing more on them at one end (CMe2, CF2) make it neither. */
function ezAcross(mol: FMol, byAtom: Map<number, number[]>, bond: FBond): boolean {
  const all = bondIndicesAt(byAtom, [bond.a, bond.b]).map((i) => mol.bonds[i]);
  const two = ([end, far]: [number, number]): boolean => {
    const on = all.filter((b) => b !== bond && (b.a === end || b.b === end)).map((b) => (b.a === end ? b.b : b.a)).filter((k) => k !== far && !(mol.atoms[k].sym === 'H' && !mol.atoms[k].iso));
    const alike = on.length === 2 && mol.atoms[on[0]].sym === mol.atoms[on[1]].sym && mol.atoms[on[0]].iso === mol.atoms[on[1]].iso && on.every((k) => bondIndicesAt(byAtom, [k]).length === 1);
    return on.length === 1 || (on.length === 2 && !alike);
  };
  return two([bond.a, bond.b]) && two([bond.b, bond.a]) && (bond.stereo === 'wavy' || laidOutDouble(mol.atoms, all.map((b) => ({ a: b.a, b: b.b, order: b.order, stereo: b.stereo === 'wavy' ? 3 : 0 })), bond.a, bond.b));
}

/** The character of a label that a bond to its atom `k` meets, the first that joins it there, or 0 when none does. */
function joinCharacter(label: string, k: number, b: FBond, toMetal: boolean): number {
  const takes = b.dative || b.hbond ? 0 : b.order;
  for (let at = 1; at <= Math.min(label.length, 200); at++) if (labelJoinAt(label, takes, at, takes, toMetal).k === k) return at;
  return 0;
}

/**
 * A group of a file joined by a bond at each of two atoms, when it is its label read with a bond at each end (linkRead)
 * as the writer here writes it: the atoms at the label's left and right ends, the bond at the right end, and whether the ends differ.
 */
function linkedAsWritten(label: string, mol: FMol, atoms: number[], inside: readonly FBond[], crossing: readonly FBond[], inG: ReadonlySet<number>): { left: number; right: number; last: FBond; differ: boolean } | null {
  if (crossing.length !== 2 || crossing.some((x) => x.dative || x.hbond || x.endpts)) return null;
  for (const [l, r] of [[crossing[0], crossing[1]], [crossing[1], crossing[0]]]) {
    const link = linkRead(label, l.order, r.order);
    if (!link || link.graph.atoms.length !== atoms.length) continue;
    const end = (x: FBond) => (inG.has(x.a) ? x.a : x.b);
    if (end(l) !== atoms[link.left] || end(r) !== atoms[link.right]) continue;
    const plain = atoms.every((k, i) => { const x = mol.atoms[k], w = link.graph.atoms[i]; return !!x && x.sym === SYMBOLS[w.z] && !x.label && !x.charge && !x.iso === !w.iso && (x.iso ?? 0) === (w.iso ?? 0) && !x.rad && !x.enh && !x.map && !x.list && !x.query; });
    // (a benzene ring's bonds by either way of drawing them)
    const between = (a: number, b: number) => `${Math.min(a, b)}-${Math.max(a, b)}`, round = new Set(link.graph.bonds.filter((b) => b.order === 1.5).map((b) => between(atoms[b.a], atoms[b.b])));
    const key = (a: number, b: number, order: number) => { const k = between(a, b); return round.has(k) ? k : `${k}:${order}`; };
    const want = link.graph.bonds.map((b) => key(atoms[b.a], atoms[b.b], b.order)).sort().join(), have = inside.map((b) => key(b.a, b.b, b.order)).sort().join();
    // (not one drawn with stereo of its own, a cis or trans CH=CH, or with a query bond, which the label couldn't say)
    if (!plain || inside.some((b) => b.query || b.topo || b.dative || b.hbond || b.endpts) || want !== have || inside.some((b) => b.stereo && b.stereo !== 'wavy') || inside.some((b) => b.order === 2 && b.stereo !== 'wavy' && !round.has(between(b.a, b.b)) && bent(mol, b, inside, crossing))) continue;
    // (nor a saturated or half-saturated ring where the label's is aromatic: each of its carbons has one double bond in the ring, or 1½ bonds)
    const ofRing = [...new Set(link.graph.bonds.filter((b) => b.order === 1.5).flatMap((b) => [atoms[b.a], atoms[b.b]]))];
    const inRing = inside.filter((b) => round.has(between(b.a, b.b)));
    if (!ofRing.every((k) => { const own = inRing.filter((b) => b.a === k || b.b === k); return mol.atoms[k].sym !== 'C' || own.every((b) => b.order === 1.5) || own.filter((b) => b.order === 2).length === 1; })) continue;
    const from = (k: number) => graphSmilesOf(startingAt(link.graph, k));
    return { left: atoms[link.left], right: atoms[link.right], last: r, differ: from(link.left) !== from(link.right) };
  }
  return null;
}

/**
 * The atom by which a file's group is its label, OAc or O2CMe, when it is a carboxylate between two metals as the writers here write
 * it: a bond from one oxygen and the pair of the C=O's to the other metal, or with a − a pair from each. Null when it is no such group.
 */
function bridgingCarboxylate(label: string, mol: FMol, atoms: number[], crossing: readonly FBond[], near: FBond[], inG: ReadonlySet<number>): number | null {
  const end = (x: FBond) => (inG.has(x.a) ? x.a : x.b), out = (x: FBond) => mol.atoms[inG.has(x.a) ? x.b : x.a];
  if (crossing.length !== 2 || crossing.some((x) => x.order !== 1 || x.hbond || x.endpts || x.stereo || !isMetal(elementNumber(out(x)?.sym ?? '') ?? 0) || mol.atoms[end(x)]?.sym !== 'O')) return null;
  const charge = atoms.reduce((t, k) => t + (mol.atoms[k]?.charge ?? 0), 0), plain = crossing.filter((x) => !x.dative);
  if (plain.length !== (charge ? 0 : 1)) return null;
  const at = charge ? crossing.map(end).find((k) => mol.atoms[k].charge === -1) : end(plain[0]);
  const reading = at === undefined || !carboxylateEnds({ label, charge }) ? null : atomLabelGraph({ label, charge }, charge ? 0 : 1);
  return reading && sameAsLabel(label, reading, mol, atoms, charge ? 0 : 1, at, near) ? at! : null;
}

/** The graph with atom `k` first. */
function startingAt(g: MiniGraph, k: number): MiniGraph {
  const swap = (i: number) => (i === 0 ? k : i === k ? 0 : i);
  return { atoms: g.atoms.map((_, i) => g.atoms[swap(i)]), bonds: g.bonds.map((b) => ({ ...b, a: swap(b.a), b: swap(b.b) })) };
}

/** Whether a double bond's neighbors stand off its line at both ends, so its places say cis or trans. */
function bent(mol: FMol, b: FBond, ...others: (readonly FBond[])[]): boolean {
  const p = mol.atoms[b.a], q = mol.atoms[b.b], dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy) || 1;
  const off = (at: number, o: FAtom) => others.flat().some((x) => {
    if (x === b || (x.a !== at && x.b !== at)) return false;
    const n = mol.atoms[x.a === at ? x.b : x.a], e = Math.hypot(n.x - o.x, n.y - o.y) || 1;
    return Math.abs((n.x - o.x) * dy - (n.y - o.y) * dx) / (l * e) > 0.05;
  });
  return off(b.a, p) && off(b.b, q);
}

/**
 * Whether a group is joined only by lone pairs to its one metal, the N of a pyridine to COMn(CO)5: the writer puts them on the metal
 * wherever the label has it, so the group may be its label joined at another atom than its first. `at`: the group's place in the bonds, when it isn't `head`.
 */
function onlyToMetal(atoms: readonly FAtom[], group: readonly number[], head: number, crossing: readonly FBond[], at = head): boolean {
  const metal = (k: number) => isMetal(elementNumber(atoms[k]?.sym ?? '') ?? 0);
  // (not with an atom map in it, one on the Cl of ClPd: the label takes the metal's alone)
  return metal(head) && crossing.every((b) => b.dative && b.b === at) && group.every((k) => (k === head || !metal(k)) && !atoms[k]?.map);
}

/**
 * Whether a group's label is matched with its dative join counted as a single bond as well as as
 * none (contract, cmlMolecule): in a file written here, which has written it both ways, and for an
 * N2 or O2 label, whose single-bond reading is another program's N–N or O–O group as it was read
 * before. Otherwise another program's group is read only as the writer here writes the label back,
 * the dative join counting nothing: a C(=O)[O-] group labelled CO2 on a metal is not a CO2 label
 * with a charge, which would be written back as O=C=O with the charge on its carbon; coordinators #1289.
 */
function labelsBothWays(label: string, ours: boolean, crossing: readonly FBond[]): boolean {
  return ours || diatomicOrder(label) !== undefined || labelValence(crossing) === labelValence(crossing, false);
}

/**
 * The valence a label takes from its bonds to the rest (`own`: a dative or hydrogen bond takes none,
 * as Contract Label counts since PR #1074; BIOVIA CTfile Formats: V3000 bond type 9 coordination,
 * 10 hydrogen bond). Files written here before, and other programs, can count such a bond as single.
 */
function labelValence(crossing: readonly FBond[], own = true): number {
  return crossing.reduce((t, b) => t + (own && (b.dative || b.hbond) ? 0 : Math.round(b.order)), 0);
}

/**
 * A label's graph as the molfile writer expands it, or null when it can't be read. `bonded`: the
 * label is bonded, by dative bonds only when `ext` is 0, so it is read from its text as the writer
 * reads a bonded label (atomLabelGraph), its first atom the one joined, not as a lone species.
 */
function labelAsWritten(label: string, ext: number, outside: FAtom[], bonded = false): MiniGraph | null {
  if (isCarbonylLabel(label) && outside.some((a) => a && !a.label && isMetal(elementNumber(a.sym) ?? 0))) return CARBONYL_AS_DRAWN;
  let g: MiniGraph | null = null;
  if (!ext && bonded) return labelGraph(label, 0);
  if (!ext) { const sp = readSpecies(label, { fragments: true }); if (sp && !sp.expected && !sp.graph.atoms.some((a) => a.dummy)) g = sp.drawn ?? sp.graph; }
  return g ?? labelGraph(label, ext, outside.length) ?? (ext ? null : labelGraph(label, 1));
}

/**
 * A label's graph with a charge of the whole group beside it, as the molfile writer writes it: a phosphate's 2−
 * on two oxygens, a lone ion's (loneIonAsFiled, chargedDiatomic). Null where its charge goes on the label's own atoms as they are.
 */
function ionAsWritten(label: string, charge: number, ext: number, bonded: boolean): MiniGraph | null {
  if (!charge || Math.abs(charge) > 4) return null;
  const g = (bonded ? null : loneIonAsFiled(label, charge)) ?? chargedDiatomic(label, ext, charge) ?? atomLabelGraph({ label, charge }, ext);
  // (a charge typed in the label is its text's, not beside it)
  return g && !labelCharge(label) && netCharge(g) === charge ? g : null;
}

/**
 * A label's Kekulé structures (kekuleForms), worked out once for each label graph and attachment:
 * the label reader gives the same graph for each copy of one label (its reading is cached), so a
 * file with thousands of the same abbreviation works them out once, not once per copy. The graphs
 * are never changed once read, and a graph made for one comparison (with its coordination bonds
 * taken off) is simply not met again. All are let go once they hold MAX_FORM_BONDS bonds in all, so
 * a session of files with many large aromatic labels doesn't keep them.
 */
let FORMS = new WeakMap<MiniGraph, Map<number | undefined, ReturnType<typeof kekuleForms>>>();
let formBonds = 0;
const MAX_FORM_BONDS = 50_000;
function labelForms(g: MiniGraph, attachment: number | undefined): ReturnType<typeof kekuleForms> {
  const kept = FORMS.get(g)?.get(attachment);
  if (kept) return kept;
  const forms = kekuleForms(g, attachment);
  const size = forms.length * g.bonds.length;
  if (formBonds + size > MAX_FORM_BONDS) { FORMS = new WeakMap(); formBonds = 0; }
  formBonds += size;
  let byAt = FORMS.get(g);
  if (!byAt) FORMS.set(g, byAt = new Map());
  byAt.set(attachment, forms);
  return forms;
}

/**
 * A group's adduct written with the charges of an ate complex (Et2O⁺–Al⁻Cl3, as AlCl3(OEt2) is
 * saved: labelAdductsAsAte) with its donors' coordination bonds instead, to compare with the label;
 * null when it has none. A donor is a neighbor of a main-group metal with a + of its own, or the carbon of carbon
 * monoxide (C≡O⁺) or an isocyanide (C≡N⁺, whose bond stays a plain one, as in the label); each gives its + back to the
 * metal, so an ion's charge is what is left there.
 */
function ateAsCoordination(mol: FMol, ids: number[], near: readonly FBond[]): { mol: FMol; near: FBond[] } | null {
  const inGroup = new Set(ids);
  const metals = new Set(ids.filter((k) => ADDUCT_MOST[elementNumber(mol.atoms[k]?.sym ?? '') ?? 0] !== undefined));
  if (!metals.size) return null;
  // (only the atoms that are asked about, not the whole file's for each group)
  const atoms: FAtom[] = [], out = near.slice();
  for (const k of ids) atoms[k] = mol.atoms[k];
  for (const b of near) for (const k of [b.a, b.b]) atoms[k] = mol.atoms[k];
  const inside = near.map((b, i) => ({ b, i })).filter(({ b }) => inGroup.has(b.a) && inGroup.has(b.b));
  // (carbons with a triple bond to an atom with a +, and that atom)
  const triple = new Map(inside.flatMap(({ b }): [number, string][] => (b.order !== 3 ? [] : mol.atoms[b.a]?.charge === 1 ? [[b.b, mol.atoms[b.a].sym]] : mol.atoms[b.b]?.charge === 1 ? [[b.a, mol.atoms[b.b].sym]] : [])));
  let changed = false;
  for (const { b, i } of inside) {
    const m = metals.has(b.a) ? b.a : b.b, d = m === b.a ? b.b : b.a;
    if (b.order !== 1 || b.dative || !metals.has(m) || metals.has(d)) continue;
    const q = atoms[d]?.charge ?? 0, by = mol.atoms[d]?.sym === 'C' ? triple.get(d) : undefined;
    // (one + each: a donor between two metals gives it to one of them)
    if ((q !== 1 && (q || !by)) || atoms[d]?.rad) continue;
    if (by !== 'N') out[i] = { ...b, a: d, b: m, dative: true };
    // (a carbene's carbon has its pair again)
    const carbene = q === 1 && atoms[d].sym === 'C';
    atoms[d] = { ...atoms[d], charge: q - 1, ...(carbene ? { rad: 1 as const } : {}) };
    atoms[m] = { ...atoms[m], charge: (atoms[m].charge ?? 0) + 1 };
    changed = true;
  }
  if (!changed) return null;
  return { mol: { ...mol, atoms }, near: out };
}

/**
 * Whether a group in a file is the label read as `g`: with an ordinary bond from each neutral
 * ligand to its metal (older files, other programs), or as the molfile writer writes it now, with
 * coordination bonds from the ligands (PdCl2(dppe), PtCl2(en)) and M←C⁻≡O⁺ for Fe(CO)5.
 */
function sameAsLabel(label: string, g: MiniGraph, mol: FMol, ids: number[], ext: number, head: number | undefined, near: readonly FBond[]): boolean {
  // (AlCl2OMe2 with a −, two methoxides, or none, an ether: the ligands its charge gives it, as it is read when the label is back; a charge typed in the label is in its text)
  const q = /[OS][A-Za-z]{1,3}2/.test(label) && !labelCharge(label) ? ids.reduce((t, k) => t + (mol.atoms[k]?.charge ?? 0), 0) : 0, spelled = q ? countedInBrackets(label, ext, q) : label;
  if (spelled !== label && spelled !== countedInBrackets(label, ext)) {
    const read = labelGraph(spelled, ext);
    return !!read && sameAsLabel(spelled, read, mol, ids, ext, head, near);
  }
  if (sameAsWritten(label, g, mol, ids, ext, head, near)) return true;
  const ate = ateAsCoordination(mol, ids, near);
  return !!ate && sameAsWritten(label, g, ate.mol, ids, ext, head, ate.near);
}

/** The charge beside a label, which tells a cobalt's superoxide from its peroxide: the group's in the file less what the label itself says. */
const chargeBeside = (g: MiniGraph, mol: FMol, ids: number[]): number => ids.reduce((t, k) => t + (mol.atoms[k]?.charge ?? 0), 0) - netCharge(g);

function sameAsWritten(label: string, g: MiniGraph, mol: FMol, ids: number[], ext: number, head: number | undefined, near: readonly FBond[]): boolean {
  // (an ion's complex, [Co(NH3)6]3+, comes with its ligands' coordination bonds: a file from before they were written has none)
  const own = g.bonds.filter((b) => b.order === 9), bare: MiniGraph = own.length ? { atoms: g.atoms, bonds: g.bonds.filter((b) => b.order !== 9) } : g;
  if (sameGroupAsLabel(bare, mol, ids, ext, head, near)) return true;
  if (own.length) {
    if (sameWithBonds(own, bare, mol, ids, ext, head, near)) return true;
    // (a cobalt complex of O2, a superoxide or a peroxide by the charge beside it, Co(en)2(O2) with a 2+)
    const q = ext || !g.atoms.some((a) => a.z === 27) ? 0 : chargeBeside(g, mol, ids), lone = q ? labelGraph(label, 0) : null, given = lone && givenPairs(lone, label, { files: true, ext: 0, charge: q });
    return !!given && sameWithBonds(given.bonds.filter((b) => b.order === 9), { atoms: given.atoms, bonds: given.bonds.filter((b) => b.order !== 9) }, mol, ids, ext, head, near);
  }
  // (a chelate with a coordination bond from each donor atom, as written now, or from its first
  // only, as written before; review of PR #1083)
  // (and dba, bonded side-on, with no coordination bond, as written now, or with one from
  // the atom the label joins, as written before; review of PR #1146)
  // Files written before PR #1146 bonded every other atom of the donor's element (every N of
  // pyrazine) and dba's O: read too, so a label saved then is still the label when reopened
  const modes: [boolean | 'element', boolean][] = [[true, true], [false, true], [true, false], [false, false], ['element', false]];
  return modes.some(([chelates, sideOn]) => sameWithCoordination(label, g, mol, ids, ext, head, near, chelates, sideOn));
}

function sameWithCoordination(label: string, g: MiniGraph, mol: FMol, ids: number[], ext: number, head: number | undefined, near: readonly FBond[], chelates: boolean | 'element', sideOn: boolean): boolean {
  // (a lone label is read as the engine gets it, with no bonds to the metal: its file graph is
  // the label's own, with the coordination bonds; review of PR #1083)
  const inGroup = new Set(ids);
  // (the label's bonds to the structure as the writer counts them, dative ones left out: a CO
  // label joined only by a dative bond is carbon monoxide, not an acyl)
  const outward = near.reduce((t, b) => t + (inGroup.has(b.a) !== inGroup.has(b.b) && !b.dative ? Math.round(b.order) : 0), 0);
  const lone = ext ? null : labelGraph(label, 0);
  const charge = chargeBeside(g, mol, ids);
  const given = givenPairs(g, label, { files: true, ext: outward, chelates, sideOn, charge }) ?? (lone && (givenPairs(lone, label, { files: true, ext: 0, chelates, sideOn, charge })
    // (a neutral cobalt(II) label's superoxide, read above, is a peroxide with a charge that makes it another state)
    ?? (charge && g.atoms.some((x) => x.rad) ? lone : null)));
  if (!given) return false;
  // (the coordination bonds take no valence, so the Kekulé structures are the rest's)
  return sameWithBonds(given.bonds.filter((b) => b.order === 9), { atoms: given.atoms, bonds: given.bonds.filter((b) => b.order !== 9) }, mol, ids, ext, head, near);
}

/** Whether a group is the label's graph `bare` with the coordination bonds `coord`, each from the same donor atom to the metal. */
function sameWithBonds(coord: MiniGraph['bonds'], bare: MiniGraph, mol: FMol, ids: number[], ext: number, head: number | undefined, near: readonly FBond[]): boolean {
  const inGroup = new Set(ids);
  const fileDative = near.filter((b) => b.dative && inGroup.has(b.a) && inGroup.has(b.b));
  const metalAt = (k: number) => isMetal(elementNumber(mol.atoms[k]?.sym ?? '') ?? 0);
  // (each from its donor to the metal, as the bond type says: BIOVIA CTfile Formats, V3000 type 9)
  if (fileDative.length !== coord.length || fileDative.some((b) => metalAt(b.a) || !metalAt(b.b))) return false;
  // (matched as bonds of their own, so each joins the same donor atom as the label's: a bond from
  // a phenyl carbon of PPh3 is not the P's; review of PR #1083)
  return sameGroupAsLabel(bare, mol, ids, ext, head, near, coord);
}

/**
 * A group's atom elements, connectivity, bond orders, mass numbers and radicals and, when bonded,
 * its attachment atom.
 * Hydrogens drawn as atoms are left aside, as the label's own are; a ring drawn in any of its
 * Kekulé structures matches the label's.
 */
function sameGroupAsLabel(g: MiniGraph, mol: FMol, ids: number[], ext: number, head: number | undefined, near: readonly FBond[], coord?: MiniGraph['bonds']): boolean {
  // (a group bigger than any label is read into, with hydrogens drawn as atoms besides, is not
  // that label: no need to look further)
  if (ids.length > MAX_LABEL_ATOMS * 4 || new Set(ids).size !== ids.length) return false;
  // (an atom list or query atom has narrowing a label can't say, a hydrogen-first list [H,F] too, which is read as
  // a hydrogen and would be left aside with the plain hydrogens below: the group stays drawn out, so Open still
  // warns of it; outside review of PR #1244)
  if (ids.some((k) => mol.atoms[k]?.list || mol.atoms[k]?.query)) return false;
  // (a map number on any atom but the label's first would be lost: the label has one atom to carry it)
  const mapped = head ?? ids[0];
  if (ids.some((k) => k !== mapped && mol.atoms[k]?.map)) return false;
  // (with no bond out of the group, the label takes the map number of the group's first atom and
  // writes it on the label's first atom: so that atom must be the label's first, not the O of CO2
  // listed before its C; outside review of PR #1244)
  const at = head ?? (mol.atoms[ids[0]]?.map ? ids[0] : undefined);
  // (the label's radicals are worked out once, and only for a group that passes the cheap checks)
  let rads: number[] | undefined;
  const getRadicals = () => rads ??= labelRadicals(g, ext);
  // (where the group's atoms have a radical, it is matched atom by atom, as mass numbers are: CHCH3
  // is not a group with the radical on its other carbon)
  const matchRadicals = ids.some((k) => mol.atoms[k]?.rad) ? getRadicals : undefined;
  // (the label's Kekulé structures, the same for both passes: worked out once, when a pass first needs them)
  let kekule: ReturnType<typeof kekuleForms> | undefined;
  const getForms = () => kekule ??= labelForms(g, at === undefined ? undefined : 0);
  // as drawn first (H2, HBF4), then with the plain hydrogens on both sides left aside; nor one whose
  // atoms carry a mass number or a radical the label doesn't say (a 13C or a radical in an "OMe"
  // group): the label's atom would drop them, so the group stays drawn out
  return [false, true].some((noH) => sameGroupAtoms(g, mol, ids, at, noH, near, getForms, matchRadicals, coord))
    && sameMarks(g, ids.map((k) => mol.atoms[k]), getRadicals);
}

/**
 * (`near`: the molecule's bonds, or at least every one touching the group, in their order in it;
 * `getForms`: the label's Kekulé structures, worked out once for both passes;
 * `getRadicals`: the label's radicals, labelRadicals, to match the atoms' atom by atom, asked for
 * only after the counts, elements and bond count match)
 */
function sameGroupAtoms(g: MiniGraph, mol: FMol, ids: number[], head: number | undefined, noH: boolean, near: readonly FBond[], getForms: () => ReturnType<typeof kekuleForms>, getRadicals?: () => number[], coord?: MiniGraph['bonds']): boolean {
  const generic = (sym: string) => /^(\*|R#?|R\d*|A|Q|X|Du)$/.test(sym);
  // the label's own atoms, with its plain hydrogens left aside as the file's are
  const keep = g.atoms.map((a, k) => !noH || k === 0 || !(a.z === 1 && !a.iso && !a.dummy));
  const at = new Map<number, number>();
  keep.forEach((y, k) => { if (y) at.set(k, at.size); });
  const kept = noH ? ids.filter((k) => k === head || !(mol.atoms[k]?.sym === 'H' && !mol.atoms[k]?.iso)) : ids;
  // (different atom counts or elements: not the label, before any Kekulé structures are worked out)
  if (kept.length !== at.size) return false;
  // charges are matched atom by atom when the label's text has them (C[NH3+], N=[N+]=[N-]); a label
  // without them takes the group's charge as a whole (PPh3 with +)
  const charged = g.atoms.some((a) => a.charge);
  const indices = new Map(kept.map((k, i) => [k, i]));
  const atoms: MiniGraph['atoms'] = [];
  for (const k of kept) {
    const a = mol.atoms[k];
    // (an undefined part of a label, the R of OR, may come back as a label "*" or "R" atom)
    // (an atom list or query atom has narrowing a label can't say: the group stays drawn out, so Open still warns of it)
    if (!a || (a.label && !generic(a.sym)) || a.list || a.query) return false;
    const z = generic(a.sym) ? 0 : elementNumber(a.sym);
    if (z === undefined) return false;
    // (each atom's mass number, so a 13C on another carbon of the group is not the label's)
    atoms.push({ z, dummy: z === 0, charge: charged ? a.charge ?? 0 : 0, aromatic: false, ...(a.iso ? { iso: a.iso } : {}) });
  }
  const label: MiniGraph = {
    atoms: g.atoms.flatMap(({ z, dummy, charge, iso }, k) => keep[k] ? [{ z, dummy, charge, aromatic: false, ...(iso ? { iso } : {}) }] : []),
    bonds: [],
  };
  const elements = (xs: MiniGraph['atoms']) => xs.map((a) => (a.dummy ? 0 : a.z)).sort((u, v) => u - v).join(',');
  if (elements(atoms) !== elements(label.atoms)) return false;
  const inGroup = new Set(ids);
  const bonds: MiniGraph['bonds'] = [];
  // (a wedge or hash inside the group is one the label can't say, except where its own group has R/S
  // (an abbreviation's SMILES with @), which must then be the same: sameStereo)
  const marked = hasStereoMarks(g);
  for (const b of near) {
    if (!inGroup.has(b.a) || !inGroup.has(b.b)) continue;
    // (a coordination bond, where the label has them, is matched as one: order 9 on both sides)
    if ((b.dative && !coord) || b.hbond || b.query || b.endpts?.length || (b.order === 1 && b.stereo && !marked)) return false;
    const a = indices.get(b.a), c = indices.get(b.b);
    if (a === undefined || c === undefined) continue;
    bonds.push({ a, b: c, order: b.dative ? 9 : b.order });
  }
  // the label's Kekulé structures, worked out with its hydrogens and charges (an NH in a pyrrole
  // takes no double bond), then its plain hydrogens left aside as the file's are
  const strip = (bs: MiniGraph['bonds']) => bs.filter((b) => at.has(b.a) && at.has(b.b)).map((b) => ({ a: at.get(b.a)!, b: at.get(b.b)!, order: b.order }));
  const coordAt = coord ? strip(coord.map((b) => ({ ...b, order: 9 }))) : [];
  label.bonds = [...strip(g.bonds), ...coordAt];
  if (label.bonds.length !== bonds.length) return false;
  const rads = getRadicals?.();
  if (rads) {
    kept.forEach((k, i) => {
      const rad = mol.atoms[k].rad;
      if (rad) atoms[i].rad = rad;
    });
    for (const [k, i] of at) if (rads[k]) label.atoms[i].rad = rads[k];
  }
  const forms = getForms().map((f) => [...strip(f), ...coordAt]);
  return sameGroupGraph(label, { atoms, bonds }, head === undefined ? undefined : indices.get(head), forms)
    && (marked ? sameStereo({ atoms: g.atoms.filter((_, k) => keep[k]), bonds: label.bonds }, bonds, mol, kept, head, near) : !hasEZ({ atoms, bonds }, mol, kept, near));
}

/** The bonds of a molfile group from each of its atoms (`kept`) to the rest of the molecule. */
const outerBonds = (kept: readonly number[], near: readonly FBond[]): number[] => {
  const inside = new Set(kept), n = new Map<number, number>();
  for (const b of near) for (const [k, o] of [[b.a, b.b], [b.b, b.a]]) if (inside.has(k) && !inside.has(o)) n.set(k, (n.get(k) ?? 0) + 1);
  return kept.map((k) => n.get(k) ?? 0);
};

/** Is bond `at` of a group, in a ring, laid out with the ring going off to opposite sides of it at its two ends? `place`: where each atom is. */
function transInRing(g: Pick<MiniGraph, 'atoms' | 'bonds'>, at: number, place: (k: number) => { x: number; y: number }): boolean {
  const { a, b } = g.bonds[at], next = g.atoms.map(() => [] as number[]);
  for (const x of g.bonds) { next[x.a].push(x.b); next[x.b].push(x.a); }
  /** The shortest way from one atom to another bonded to it, not by their bond: each atom's place in it, by the one after. */
  const way = (start: number, end: number): Map<number, number> => {
    const from = new Map([[start, start]]), queue = [start];
    for (let q = 0; q < queue.length && !from.has(end); q++) for (const y of next[queue[q]]) if (!from.has(y) && !(queue[q] === start && y === end)) { from.set(y, queue[q]); queue.push(y); }
    return from;
  };
  const size = (from: Map<number, number>, start: number, end: number): number => { let n = 1; for (let k = end; k !== start; k = from.get(k)!) n++; return n; };
  // (a porphyrin's large ring turns in and out at its pyrroles: a C=C at an atom of a small ring too says nothing of cis or trans)
  if ([a, b].some((e) => next[e].some((n) => { const w = way(e, n); return w.has(n) && size(w, e, n) < 8; }))) return false;
  const from = way(a, b);
  if (!from.has(b)) return false;
  let first = b;
  while (from.get(first) !== a) first = from.get(first)!;
  const p = place(a), q = place(b);
  // (nor is a ring closed by one very long bond drawn as a ring: a label's own large ring as laid out here, a zigzag)
  const long = 2 * Math.hypot(q.x - p.x, q.y - p.y);
  for (let k = b; k !== a; k = from.get(k)!) { const u = place(k), v = place(from.get(k)!); if (Math.hypot(u.x - v.x, u.y - v.y) > long) return false; }
  const side = (k: number) => { const r = place(k), s = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x); return Math.abs(s) < 0.1 * Math.hypot(q.x - p.x, q.y - p.y) * Math.hypot(r.x - p.x, r.y - p.y) ? 0 : Math.sign(s); };
  return side(first) * side(from.get(b)!) < 0;
}

/** Whether a file's group (its atoms `kept`, as `g`) has a double bond laid out cis or trans, which a label with no stereo of its own would lose. */
function hasEZ(g: Pick<MiniGraph, 'atoms' | 'bonds'>, mol: FMol, kept: readonly number[], near: readonly FBond[]): boolean {
  if (!g.bonds.some((b) => b.order === 2)) return false;
  const outer = outerBonds(kept, near), either = eitherDoubles(g, outer);
  // (a C=C in a ring of eight atoms or more laid out trans, trans-cyclooctene's: the label's own ring is laid out cis)
  if (g.bonds.length >= g.atoms.length && eitherDoubles(g, outer, 8).some((x, i) => x && !either[i] && transInRing(g, i, (k) => mol.atoms[kept[k]]))) return true;
  if (!either.includes(true)) return false;
  const bonds = near.filter((b) => mol.atoms[b.a] && mol.atoms[b.b]).map((b) => ({ a: b.a, b: b.b, order: b.order, stereo: b.stereo === 'wavy' ? 3 : 0 }));
  return g.bonds.some((b, i) => either[i] && laidOutDouble(mol.atoms, bonds, kept[b.a], kept[b.b]));
}

/**
 * Whether a file's group has the R/S and E/Z of the label it matches: its atoms (`kept`) in the
 * label's order, as the molfile writer writes them. In another order (another program's file) the two
 * can't be compared, nor where the file shows a centre by a wedge to a hydrogen, and a Racemic or
 * Relative group on an atom inside is one the label can't keep: the group is then drawn out as it is.
 */
function sameStereo(g: MiniGraph, bonds: MiniGraph['bonds'], mol: FMol, kept: number[], head: number | undefined, near: readonly FBond[]): boolean {
  const pair = (b: { a: number; b: number }) => `${Math.min(b.a, b.b)}-${Math.max(b.a, b.b)}`;
  const theirs = new Map(bonds.map((b) => [pair(b), b.order]));
  const index = new Map(kept.map((k, i) => [k, i]));
  // (a double bond at the same place, an aromatic ring's either way round)
  const inOrder = g.bonds.every((b) => { const o = theirs.get(pair(b)); return o !== undefined && (o === b.order || (g.atoms[b.a].aromatic && g.atoms[b.b].aromatic)); })
    && g.atoms.every((a, i) => a.dummy || SYMBOLS[a.z] === mol.atoms[kept[i]].sym);
  if (!inOrder || kept.some((k) => k !== head && mol.atoms[k].enh && mol.atoms[k].enh!.type !== 'abs')) return false;
  // (then the atoms it is bonded to, for a mark that names the bond it joins by)
  const places = kept.map((k) => mol.atoms[k]);
  const at = (k: number) => { let i = index.get(k); if (i === undefined) { i = places.push(mol.atoms[k]) - 1; index.set(k, i); } return i; };
  const plainH = (k: number) => mol.atoms[k]?.sym === 'H' && !mol.atoms[k]?.iso && !index.has(k);
  if (near.some((b) => b.order === 1 && b.stereo && (index.has(b.a) || index.has(b.b)) && (plainH(b.a) || plainH(b.b)))) return false;
  // (the double bonds the label could have either way round: a cis or trans of the file's there is not the label's)
  const either = eitherDoubles(g, outerBonds(kept, near)), open = g.bonds.filter((_, i) => either[i]);
  return hasLabelStereo(g, places, near.filter((b) => (index.has(b.a) || index.has(b.b)) && mol.atoms[b.a] && mol.atoms[b.b] && !plainH(b.a) && !plainH(b.b))
    .map((b) => ({ a: at(b.a), b: at(b.b), order: b.order, stereo: b.stereo === 'wedge' ? 1 : b.stereo === 'hash' ? 6 : b.stereo === 'wavy' ? (b.order === 2 ? 3 : 4) : 0 })), open);
}

/**
 * The radical on each atom of a label's graph, as a molfile's (2 doublet, 1 carbene): an atom
 * shown with fewer hydrogens than its valence gives (sameMarks). `ext`: the bonds to the label.
 */
function labelRadicals(g: MiniGraph, ext: number): number[] {
  const used = g.atoms.map((_, k) => (k === 0 ? ext : 0));
  for (const b of kekulize(g)) { used[b.a] += b.order; used[b.b] += b.order; }
  return g.atoms.map((ga, k) => {
    const missing = ga.hCount !== undefined && hasImplicitH(ga.z) ? implicitHydrogens(ga.z, used[k], ga.charge) - ga.hCount : 0;
    return missing === 1 ? 2 : missing === 2 ? 1 : 0;
  });
}

/**
 * Whether a group's atoms carry no isotope or radical beyond what its label says: mass numbers and
 * radicals by element as the label writes them. A label's atom shown with fewer hydrogens than its
 * valence gives is a radical (NO2 or Ph3C on its own, as the molfile writer writes it: one missing
 * hydrogen a doublet, two a carbene).
 */
function sameMarks(g: MiniGraph, atoms: (FAtom | undefined)[], getRadicals: () => number[]): boolean {
  // (unmarked atoms match a label with no mass numbers: a 13C label would change the group)
  if (!atoms.some((a) => a?.iso || a?.rad)) return !g.atoms.some((a) => a.iso);
  const rads = getRadicals();
  const radOf = (k: number) => rads[k];
  const key = (xs: string[]) => xs.sort().join(',');
  const isoKey = (xs: { z: number; iso?: number }[]) => key(xs.filter((x) => x.iso).map((x) => `${x.z}:${x.iso}`));
  const radKey = (xs: { z: number; rad: number }[]) => key(xs.filter((x) => x.rad).map((x) => `${x.z}:${x.rad}`));
  const mine = atoms.filter((a): a is FAtom => !!a).map((a) => ({ z: elementNumber(a.sym) ?? 0, iso: a.iso, rad: a.rad ?? 0 }));
  return isoKey(mine) === isoKey(g.atoms) && radKey(mine) === radKey(g.atoms.map((a, k) => ({ z: a.z, rad: radOf(k) })));
}

/** The molecules of an SD file. */
export function readSdfMols(text: string): FMol[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: FMol[] = [];
  let i = 0;
  while (i < lines.length) {
    const got = molAt(lines, i);
    if (got) out.push(got.mol);
    // on to the line after the record's $$$$
    let j = got ? got.end : i;
    while (j < lines.length && !lines[j].startsWith('$$$$')) j++;
    i = j + 1;
  }
  return out;
}

/** An RXN file (V2000 or V3000) as a scene: the reactants, agents and products, to be laid out in a row. */
export function readRxnFile(text: string): FScene | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const head = lines.findIndex((l) => l.trimStart().startsWith('$RXN'));
  if (head < 0) return null;
  // (an RXN file written here: its line 3 names this program after six initials columns)
  const ours = /^.{6}Chemweav/.test(lines[head + 2] ?? '');
  const mols: FMol[] = [];
  if (lines[head].includes('V3000')) {
    let role: FRole | null = null;
    // (the COUNTS line: reactants, products and, optionally, agents; BIOVIA CTfile Formats, V3000 RXN)
    let want: [number, number, number | null] | null = null;
    const had: Record<FRole, number> = { reactant: 0, product: 0, agent: 0 };
    for (let i = head + 1; i < lines.length; i++) {
      // (past the header's name, program and comment lines, free text that can start with $RXN)
      if (i > head + 3 && RD_RECORD.test(lines[i])) break;
      const w = v30Words(lines[i]);
      if (w === null) continue;
      const c = /^COUNTS\s+(\d+)\s+(\d+)(?:\s+(\d+))?/.exec(w);
      if (c && !want && !role) { want = [+c[1], +c[2], c[3] === undefined ? null : +c[3]]; continue; }
      const m = /^BEGIN (REACTANT|PRODUCT|AGENT)$/.exec(w);
      if (m) { role = m[1] === 'REACTANT' ? 'reactant' : m[1] === 'PRODUCT' ? 'product' : 'agent'; continue; }
      if (/^END (REACTANT|PRODUCT|AGENT)$/.test(w)) { role = null; continue; }
      if (role && w === 'BEGIN CTAB') {
        const got = v3000At(lines, i, '', false, ours);
        if (!got) return null;
        // (a connection table cut short, with no COUNTS line or no END CTAB: not read, rather than
        // opened as a molecule with its atoms or bonds missing; outside review of PR #1318)
        const own = lines.slice(i + 1, got.end).map(v30Words);
        if (!own.some((x) => x !== null && /^COUNTS\s/.test(x)) || own[own.length - 1] !== 'END CTAB') return null;
        // (an empty one, its atom block left out, is counted, as the file counts it, but not drawn)
        had[role]++;
        if (got.mol.atoms.length) mols.push({ ...got.mol, role, ...solidText(['', '', '', '  0  0  0     0  0            999 V3000', ...lines.slice(i, got.end), 'M  END', '']) });
        i = got.end - 1;
      }
    }
    // (a file cut short, at a molecule's end, holds fewer molecules than its COUNTS line names, or
    // has no COUNTS line, or ends inside a reactant, product or agent block: not read, as the V2000
    // branch does, rather than opened with products missing; outside review of PR #1318)
    if (!want || role) return null;
    // (nor one that holds more than it names: which of them belong to the reaction can't be told)
    if (had.reactant !== want[0] || had.product !== want[1] || (want[2] !== null && had.agent !== want[2])) return null;
  } else {
    const counts = rxnV2000Counts(lines[head + 4] ?? '');
    if (!counts) return null;
    const { nr, np, na } = counts;
    let i = head + 5, k = 0;
    while (i < lines.length && !RD_RECORD.test(lines[i])) {
      if (!lines[i].startsWith('$MOL')) { i++; continue; }
      const got = molAt(lines, i + 1);
      if (!got) return null;
      const role: FRole = k < nr ? 'reactant' : k < nr + np ? 'product' : 'agent';
      mols.push({ ...got.mol, role, ...solidText([...lines.slice(i + 1, got.end), '']) });
      k++;
      i = got.end;
    }
    // (fewer molecules than the counts line names, or more: not read, rather than one left out without a word)
    if (k < nr + np + (na ?? 0) || (na !== null && k > nr + np + na)) return null;
  }
  // (every program's molecules are kept where they stand, as this program's are, unless the file
  // gives them no usable places: the maintainer, 2026-11-23, F7b Needs Owner 1)
  return { mols, arrows: [], pluses: [], texts: [], keepPlaces: true };
}

// ---------------------------------------------------------------- XML formats (MRV, CML)

function parseXml(text: string): Document | null {
  try {
    // (its DOCTYPE cut out, and one declaring entities refused, as the other XML readers do: an
    // entity swelling into a huge text would hang the app; nested deeper than the parts of an Office
    // file may be, refused before it is parsed, as the parser's time grows with the square of the depth)
    const doc = parseNoDoctype(text);
    if (doc.getElementsByTagName('parsererror').length) return null;
    return doc;
  } catch {
    return null;
  }
}

/**
 * The child elements of `el`, or those with this local name (any namespace). (Walked sibling to sibling: the
 * command line's XML reader, jsdom's, looks up each `children[i]` from the start, so going through
 * `children` takes time in the square of their number: 16 s for 16,000 bonds; coordinators #659.)
 */
function kids(el: Element, name?: string): Element[] {
  const out: Element[] = [];
  for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (name === undefined || c.localName === name) out.push(c);
  return out;
}
const below = (el: Element | Document, name: string): Element[] => Array.from(el.getElementsByTagNameNS('*', name));
const num = (s: string | null | undefined) => { const v = parseFloat(s ?? ''); return Number.isFinite(v) ? v : 0; };

/** The most atoms and bonds contracted Marvin groups add to a molecule when expanded, and how deep they nest. */
const MAX_GROUP_ATOMS = 20000;
// (bonds counted too: a group's bonds are copied at each placeholder, and a damaged file can list
// any number between two atoms; twice the atoms leaves room for rings)
const MAX_GROUP_BONDS = 2 * MAX_GROUP_ATOMS;
const MAX_GROUP_DEPTH = 32;
/** A Marvin group's child molecule as listed: its atom rows, its attachment points and how many there are. */
interface GroupParts { rows: Record<string, string>[]; listed: Element[]; points: number; net?: number; /** Whether its atoms have isotopes, radicals or map numbers. */ more?: boolean }

interface GroupBudget {
  left: number;
  /** The bonds expanded groups may still add (MAX_GROUP_BONDS). */
  bondsLeft: number;
  depth: number;
  memo: Map<Element, { child: FMol; ids: Map<string, FAtom>; indices?: number[]; head?: number; attachment?: Record<string, string> }>;
  /** (each group's rows read once, however many atoms name it) */
  parts: Map<Element, GroupParts>;
  /** The file was written here (a Marvin document's "generated by Chemweave" version): contract's `ours`. */
  ours?: boolean;
}

/** A fresh group budget for one file, `ours` for a file written here. */
const groupBudget = (ours = false): GroupBudget => ({ left: MAX_GROUP_ATOMS, bondsLeft: MAX_GROUP_BONDS, depth: 0, memo: new Map(), parts: new Map(), ours });

/** Marvin's bracketed groups a drawing has none of: every role but an abbreviation, a multiple group, a repeat unit, attached data and a multicentre bond's point. */
const OTHER_SGROUP = /^(Copolymer|Modification|Monomer|Mer|Mixture|Formulation|Component|Generic|Any|AnyPolymer|Crosslink|Graft)Sgroup$/;
/** Ketcher's, by its schema's group types (polymer kinds, mixtures and generic brackets; not data or query groups). */
const OTHER_KET_GROUPS = new Set(['GEN', 'COP', 'MON', 'MER', 'CRO', 'MOD', 'GRA', 'COM', 'MIX', 'FOR', 'ANY']);

/** A molecule element's groups, those listed inside a repeat or other group too (Marvin nests them), an abbreviation's own left to it; in the file's order. */
function subGroups(m: Element): Element[] {
  const out: Element[] = [];
  const todo = kids(m, 'molecule').reverse();
  while (todo.length) {
    const s = todo.pop()!;
    out.push(s);
    if (s.getAttribute('role') !== 'SuperatomSgroup' && s.getAttribute('role')) for (const k of kids(s, 'molecule').reverse()) todo.push(k);
  }
  return out;
}

/**
 * The atoms and bonds of a CML-style molecule element (MRV and CML share it): atomArray with
 * atom children or with space-separated arrays (atomID, elementType, x2, y2…), bondArray with
 * bond children. A contracted Marvin group uses its label when the label reads as the child
 * structure. Otherwise the child atoms take its place.
 */
function cmlMolecule(m: Element, mrv: boolean, byId?: Map<string, FAtom>, ctx: GroupBudget = groupBudget()): FMol {
  const atoms: FAtom[] = [];
  const idOf: string[] = [];
  const bonds: FBond[] = [];
  const index = new Map<string, number>();
  // (the atoms each molecule element holds itself, and the ids that more than one of them gives an atom)
  const ownIds = new Map<Element, Map<string, number>>(), repeated = new Set<string>();
  const groupTitle = new Map<string, { title: string; el: Element }>();
  const subs = subGroups(m);
  for (const s of subs) if (s.getAttribute('role') === 'SuperatomSgroup') groupTitle.set(s.getAttribute('id') ?? '', { title: s.getAttribute('title') ?? '', el: s });
  const contracted = new Set<string>();
  const groupOf = new Map<number, string>();
  const hTotal = new Map<number, number>();
  const singletMark = new Set<number>();
  // (the elements with an atom with no spinMultiplicity: the file gives it to them only where it means something)
  const spinless = new Set<string>();
  let placeless = 0;
  // (the atoms' depths, of a molecule given in 3-D alone: one with places on the page too is read as it is drawn there)
  const depths = new Map<number, number>();
  let solid = true;
  const vals = new Map<number, number>();
  const addAtoms = (owner: Element) => {
    for (const arr of kids(owner, 'atomArray')) {
      const list = kids(arr, 'atom');
      const rows = atomRows(arr, list);
      for (const [row, r] of rows.entries()) {
        // (an atom with no place is left out and counted, not put at 0, 0; review F554)
        const xs = r.x2 ?? r.x3, ys = r.y2 ?? r.y3;
        if (xs === undefined || ys === undefined || !Number.isFinite(parseFloat(xs)) || !Number.isFinite(parseFloat(ys))) { placeless++; continue; }
        const deep = parseFloat(r.z3 ?? '');
        if (r.x2 === undefined && r.y2 === undefined && Number.isFinite(deep)) depths.set(atoms.length, deep); else solid = false;
        const id = r.id ?? r.atomID ?? `a${atoms.length + 1}`;
        // (a label is cut to MAX_CML_LABEL characters, as readCml cuts it: cmlLabel)
        let raw = r.elementType ?? 'C';
        let sym = cmlLabel(raw);
        let label = false;
        // (a group whose name is an element's symbol, Ac, as a Word file's structure says it: saidLabel)
        const said = !mrv && list.length ? saidLabel(list[row], sym) : undefined;
        if (said) { sym = raw = said; label = true; }
        if (mrv && sym === 'R' && r.sgroupRef && r.sgroupRef !== '0' && groupTitle.has(r.sgroupRef)) {
          sym = cmlLabel(raw = groupTitle.get(r.sgroupRef)!.title) || 'R';
          label = sym !== 'R';
          contracted.add(r.sgroupRef);
          groupOf.set(atoms.length, r.sgroupRef);
        } else if (sym === 'R' && r.rgroupRef && r.rgroupRef !== '0') sym = cmlLabel(raw = 'R' + r.rgroupRef);
        else if (sym === 'Du' || sym === 'R') sym = sym === 'Du' ? '*' : 'R';
        // a label kept as an alias: Marvin's mrvAlias, or a CML atom's label
        // (on any atom, as a molfile's A line: "0", as the array form gives each atom with none, is no alias)
        const own = mrv && r.mrvAlias?.trim() !== '0' && !groupOf.has(atoms.length) ? cmlLabel(r.mrvAlias ?? '').trim() : '';
        const written = own ? r.mrvAlias! : (mrv ? '' : r.mrvAlias) || (list.length ? kids(list[row], 'label')[0]?.getAttribute('value') ?? '' : '');
        const alias = own || cmlLabel(written);
        if (alias && (sym === '*' || sym === 'R')) { sym = alias; raw = written; label = true; }
        // D and T are hydrogen with its mass, not a label (review F1c-R02)
        if (label && (sym === 'D' || sym === 'T')) label = false;
        const a: FAtom = { sym, x: num(xs), y: num(ys), ...(label ? { label } : {}), ...cutMark(raw) };
        // Marvin query atoms and atom lists (mrvQueryProps: "L,N,O:", a NOT list "L!N!O:", "0:s2;",
        // "A:", "Q:"; the character after L parts the elements, "!" for a NOT list, as EPAM Indigo's
        // cml_saver.cpp writes it and cml_loader.cpp reads it; "!L,N,O:" is taken too). "0", as the
        // array form gives each atom with none (ChemAxon, Marvin Documents format), is no properties.
        if (mrv && r.mrvQueryProps && r.mrvQueryProps.trim() !== '0') {
          const qp = r.mrvQueryProps.trim();
          const lm = /^(!?)L([,!])([^:]*)(?::(.*))?$/.exec(qp);
          if (lm) {
            Object.assign(a, atomListAtom(lm[3].split(lm[2]), lm[1] === '!' || lm[2] === '!'));
            if (lm[4]?.trim()) a.query = true;
          } else if (qp) {
            if (sym === 'L') Object.assign(a, atomListAtom([], false));
            a.query = true;
          }
        } else if (mrv && sym === 'L') {
          Object.assign(a, atomListAtom([], false));
        }
        if (own && own !== a.sym && !a.list) { aliasAtom(a, own); Object.assign(a, cutMark(r.mrvAlias!)); }
        const chg = parseInt(r.formalCharge ?? '', 10), iso = parseInt(r.isotopeNumber ?? r.isotope ?? '', 10), map = parseInt(r.mrvMap ?? '', 10);
        if (chg) a.charge = chg;
        // (an alias of D or T is the atom's mass, as in a Ketcher file)
        if (iso > 0 && own !== 'D' && own !== 'T') a.iso = iso;
        if (map > 0) a.map = map;
        // (CML's spinMultiplicity 1 is every ordinary atom's, not a singlet by itself: see singletMark
        // below; Marvin's radical="divalent1" is a singlet)
        const rad = r.radical ?? (r.spinMultiplicity === '1' ? undefined : r.spinMultiplicity);
        if (rad) a.rad = rad === 'monovalent' || rad === '2' ? 2 : rad === 'divalent1' || rad === 'divalent' || rad === '1' ? 1 : rad === 'divalent3' || rad === '3' ? 3 : undefined;
        if (!a.rad) delete a.rad;
        // Marvin's enhanced stereo: mrvStereoGroup abs, and1, or2
        const sg = /^(abs|and|or)(\d*)$/i.exec(r.mrvStereoGroup ?? '');
        if (sg) a.enh = sg[1].toLowerCase() === 'abs' ? { type: 'abs' } : { type: sg[1].toLowerCase() as 'and' | 'or', group: parseInt(sg[2], 10) || 1 };
        fixHydrogenIsotopes(a);
        // CML's hydrogenCount: every hydrogen on the atom, drawn ones included (taken off below)
        const hc = parseInt(r.hydrogenCount ?? '', 10);
        if (hc >= 0) hTotal.set(atoms.length, hc);
        if (!r.radical && r.spinMultiplicity?.trim() === '1') singletMark.add(atoms.length);
        else if (!r.radical && !r.spinMultiplicity && sym !== 'H' && sym !== 'D' && sym !== 'T') spinless.add(sym);
        // Marvin's mrvValence: the atom's whole valence, as a molfile's (ChemAxon, Marvin Documents format)
        const mv = parseInt(r.mrvValence ?? '', 10);
        if (mv >= 0) vals.set(atoms.length, mv);
        if (index.has(id)) repeated.add(id);
        index.set(id, atoms.length);
        const mine = ownIds.get(owner);
        if (mine) mine.set(id, atoms.length); else ownIds.set(owner, new Map([[id, atoms.length]]));
        idOf[atoms.length] = id;
        byId?.set(id, a);
        atoms.push(a);
      }
    }
  };
  const addBonds = (owner: Element) => {
    for (const arr of kids(owner, 'bondArray')) {
      const list = kids(arr, 'bond');
      // (the array form: atomRef1, atomRef2 and order as space-separated lists, one entry per bond; CML schema)
      const rows: { r1?: string; r2?: string; order?: string; convention?: string; queryType?: string; el?: Element }[] = list.length
        ? list.map((b) => { const [r1, r2] = (b.getAttribute('atomRefs2') ?? '').trim().split(/\s+/); return { r1, r2, order: b.getAttribute('order') ?? undefined, convention: b.getAttribute('convention') ?? undefined, queryType: b.getAttribute('queryType') ?? undefined, el: b }; })
        : arrayRows(arr).map((r) => ({ r1: r.atomRef1, r2: r.atomRef2, order: r.order || undefined, queryType: r.queryType || undefined }));
      for (const { r1, r2, order, convention, queryType, el: b } of rows) {
        const a = index.get(r1 ?? ''), c = index.get(r2 ?? '');
        if (a === undefined || c === undefined) continue;
        // (a number however it is written, 2.0 as 2)
        const o = order === undefined ? '1' : /^\s*\d+(?:\.\d*)?\s*$/.test(order) ? String(Number(order)) : order;
        const f: FBond = { a, b: c, order: o === '2' || o === 'D' ? 2 : o === '3' || o === 'T' ? 3 : o === 'A' || o === '1.5' ? 1.5 : 1 };
        // (a partial and a quadruple bond, as this program writes them, read as when a structure in a Word file is)
        const cml = b && !mrv ? cmlBondOrder(b) : 1;
        // (and the schema's partial12, aromatic, and partial23)
        if (cml === PARTIAL || cml === 4 || /^partial(?:12|23)$/.test(o)) f.order = cml;
        if (mrv && queryType) { f.order = 1; f.query = true; }
        if (convention === 'cxn:coord') f.dative = true;
        const st = b ? kids(b, 'bondStereo')[0] : undefined;
        // (as readCml reads it: text, W, H or S, or a dictRef, before a MDL convention value, 1 wedge, 6 hash, 4 either, and
        // 3 a crossed, either, double bond as Marvin writes it, coordinators #1078)
        const mark = stereoMark(st, f.order);
        if (f.order === 1 || f.order === 1.5) { if (mark === 'W') f.stereo = 'wedge'; else if (mark === 'H') f.stereo = 'hash'; else if (mark === 'S') f.stereo = 'wavy'; }
        else if (f.order === 2 && mark === 'S') f.stereo = 'wavy';
        // (this program's own looks, and Chem4Word's thick bond, as a Word file's structure is read)
        const said = b && !mrv ? c4wBondLook(b, f.order) : {};
        if (said.display === 'dative') f.dative = true;
        else if (said.display === 'hydrogen') f.hbond = true;
        else if (said.display && said.display !== 'solid' && said.display !== 'wedge' && said.display !== 'hashWedge' && said.display !== 'wavy') f.look = said.display;
        if (said.faceGuessed) f.faceGuessed = true;
        bonds.push(f);
      }
    }
  };
  addAtoms(m);
  addBonds(m);
  // (each placeholder's bonds, found without going through every bond for each: the bonds groups add
  // below touch only the placeholder they replace and new atoms, so these stay right for the rest)
  const byAtom = bondsByAtom(bonds);
  const bondsOf = (i: number) => (byAtom.get(i) ?? []).map((k) => bonds[k]);
  // Marvin keeps a contracted group's structure in a child molecule. (Each child is read once,
  // however many atoms name it, and the atoms groups add are capped: groups nested in groups that
  // share a child would otherwise multiply, review of #979.)
  const keepLabel = (i: number, parts: GroupParts) => {
    // the label keeps the group's charge, less what its text says (review F1d-R02)
    const net = (parts.net ??= parts.rows.reduce((t, r) => t + (parseInt(r.formalCharge ?? '', 10) || 0), 0));
    const ext = bondsOf(i).reduce((t, b) => t + Math.round(b.order), 0);
    const own = (labelAsWritten(atoms[i].sym, ext, [])?.atoms ?? []).reduce((t, a) => t + (a.charge ?? 0), 0);
    if (net - own) atoms[i].charge = (atoms[i].charge ?? 0) + net - own;
  };
  // (the repeat groups, with those of the groups drawn out; and the atoms put in each placeholder's place)
  const units: RepeatUnit[] = [];
  let unitsLeft = 0, othersIn = 0, linkersLeft = 0, depthsPart = false;
  const addedAt = new Map<number, number[]>();
  for (const [i, ref] of groupOf) {
    const el = groupTitle.get(ref)!.el;
    let parts = ctx.parts.get(el);
    if (!parts) {
      const rows = kids(el, 'atomArray').flatMap((arr) => atomRows(arr));
      // (an atom's sgroupAttachmentPoint is 1, 2 or "both"; newer files list them in an AttachmentPointArray)
      const listed = kids(el, 'AttachmentPointArray').flatMap((arr) => kids(arr, 'attachmentPoint'));
      const points = Math.max(listed.length, rows.reduce((t, r) => t + (r.sgroupAttachmentPoint === 'both' ? 2 : Number(r.sgroupAttachmentPoint) > 0 ? 1 : 0), 0));
      parts = { rows, listed, points };
      ctx.parts.set(el, parts);
    }
    const { rows, listed, points } = parts;
    // A group with more than one attachment point (a linker between two parts) stays its label, as
    // it was read before: which outside bond goes to which of its atoms is not worked out here.
    if (points > 1 || ctx.depth >= MAX_GROUP_DEPTH) {
      keepLabel(i, parts);
      // (what its atoms hold that the label can't say is told: queryNotes)
      if (parts.more ??= [...rows, ...kids(el, 'molecule').flatMap((s) => Array.from(s.getElementsByTagNameNS('*', 'atomArray')).flatMap((arr) => atomRows(arr)))].some((r) => [r.isotope, r.isotopeNumber, r.mrvMap].some((v) => (parseInt(v ?? '', 10) || 0) > 0)
        || !!(r.radical && r.radical !== '0') || /^[23]$/.test(r.spinMultiplicity ?? '') || /^[DT]$/.test(r.elementType ?? '') || /^[DT]$/.test(r.mrvAlias ?? ''))) linkersLeft++;
      continue;
    }
    let read = ctx.memo.get(el);
    if (!read) {
      const ids = new Map<string, FAtom>();
      ctx.depth++;
      read = { child: cmlMolecule(el, mrv, ids, ctx), ids };
      ctx.depth--;
      ctx.memo.set(el, read);
      placeless += read.child.leftOut ?? 0;
    }
    const { child, ids: childIds } = read;
    if (!child.atoms.length) continue;
    // (the attachment row, its atom and that atom's place are the same for every placeholder that names this
    // group: looked for once, as the child is read once)
    const attachment = read.attachment ??= rows.find((r) => Number(r.sgroupAttachmentPoint) > 0)
      ?? rows.find((r) => listed.some((p) => p.getAttribute('atom') === (r.id ?? r.atomID))) ?? rows[0];
    const first = childIds.get(attachment?.id ?? attachment?.atomID ?? '') ?? child.atoms[0];
    const head = read.head ??= child.atoms.indexOf(first);
    const placeholder = atoms[i];
    const crossing = bondsOf(i);
    const outside = crossing.map((b) => atoms[b.a === i ? b.b : b.a]);
    // (a dative join counted as a single bond or as none, as for a molfile's group: coordinators #1078;
    // as none only, for another program's file, as contract reads it: labelsBothWays, coordinators #1289)
    const singleToo = labelsBothWays(placeholder.sym, !!ctx.ours, crossing);
    let ext = labelValence(crossing, !singleToo);
    let reading = singleToo ? labelAsWritten(placeholder.sym, ext, outside) : null;
    // (a group bigger than any label is read into is never the label, as sameGroupAsLabel says first:
    // not compared again for each of the placeholders that point at it, which a crafted file can make
    // many; and the group's index list is made once, for both readings)
    const fits = child.atoms.length <= MAX_LABEL_ATOMS * 4;
    const childIds0 = fits ? (read.indices ??= child.atoms.map((_, k) => k)) : [];
    const ownExt = labelValence(crossing);
    // (whether the group is the label read as `rd`, each reading compared once; null: not this label.
    // A group whose head atom has an isotope or radical the label's text doesn't say, a 13CO2, is
    // matched without them and the label given them in a file written here, which writes the label
    // so, as contract does for a molfile's group: another program's 13C group stays drawn out)
    const hd = crossing.length && !onlyToMetal(child.atoms, childIds0, head, crossing, i) ? head : undefined;
    const matched = (rd: MiniGraph, e: number): Pick<FAtom, 'iso' | 'rad'> | null => {
      // (counted first, as the comparison goes through the group's bonds for each placeholder: the
      // label's group has the label's bonds, one for each hydrogen drawn as an atom and at most one
      // coordination bond for each other atom; a damaged file's group with far more, many copies of
      // one bond, is not the label)
      if (child.bonds.length > rd.bonds.length + 2 * child.atoms.length) return null;
      // (a label with R/S or E/Z of its own is compared with the atom it is bonded to beside the
      // group, where it is in the drawing: its marks may name the bond the label joins by)
      const out = crossing.length === 1 && head >= 0 && hasStereoMarks(rd) ? outside[0] : undefined;
      const mol = out ? { ...child, atoms: [...child.atoms, { ...out, x: out.x - placeholder.x + first.x, y: out.y - placeholder.y + first.y }] } : child;
      const near = out ? [...child.bonds, { ...crossing[0], ...(crossing[0].a === i ? { a: head, b: child.atoms.length } : { a: child.atoms.length, b: head }) }] : child.bonds;
      if (sameAsLabel(placeholder.sym, rd, mol, childIds0, e, hd, near)) return {};
      const k = hd ?? 0, was = child.atoms[k];
      if (!ctx.ours || !was || !(was.iso || was.rad) || rd.atoms[0]?.iso) return null;
      const bare: FAtom = { ...was };
      delete bare.iso;
      delete bare.rad;
      child.atoms[k] = bare;
      if (mol !== child) mol.atoms[k] = bare;
      let same = false;
      try { same = sameAsLabel(placeholder.sym, rd, mol, childIds0, e, hd, near); } finally { child.atoms[k] = was; }
      return same ? { ...(was.iso ? { iso: was.iso } : {}), ...(was.rad ? { rad: was.rad } : {}) } : null;
    };
    let carried = fits && reading ? matched(reading, ext) : null;
    const net = child.atoms.reduce((t, a) => t + (a.charge ?? 0), 0);
    const ion = fits && !carried ? ionAsWritten(placeholder.sym, net, ownExt, crossing.length > 0) : null, asIon = ion && matched(ion, ownExt);
    if (ion && asIon) { ext = ownExt; reading = ion; carried = asIon; }
    else if (fits && (ownExt !== ext || !singleToo) && !carried) {
      const own = labelAsWritten(placeholder.sym, ownExt, outside, true);
      const c = own ? matched(own, ownExt) : null;
      if (own && c) { ext = ownExt; reading = own; carried = c; }
    }
    // (a group holding a repeat group is never its label, which would lose the count)
    if (reading && carried && !child.leftOut && !child.units?.length) {
      if (carried.iso && !placeholder.iso) placeholder.iso = carried.iso;
      if (carried.rad && !placeholder.rad) placeholder.rad = carried.rad;
      // The label keeps the group's charge, less the charge already in its text.
      const own = asIon ? 0 : reading.atoms.reduce((t, a) => t + a.charge, 0);
      if (net - own) placeholder.charge = (placeholder.charge ?? 0) + net - own;
      // (the group's head atom carries the atom map number, as writeMrv puts it: the label has it)
      // (the first atom of the group when no bond leaves it, as for a molfile's group; sameGroupAsLabel)
      const mapped = child.atoms[crossing.length ? head : 0];
      if (!placeholder.map && mapped?.map) placeholder.map = mapped.map;
      // (and its enhanced stereo group, as writeMrv puts it there too: as contract keeps it for a molfile's group)
      if (!placeholder.enh && mapped?.enh) placeholder.enh = mapped.enh;
      continue;
    }
    // (no attachment atom found, or past the cap: the label stays)
    if (head < 0 || child.atoms.length - 1 > ctx.left || child.bonds.length > ctx.bondsLeft) { keepLabel(i, parts); continue; }
    ctx.left -= child.atoms.length - 1;
    ctx.bondsLeft -= child.bonds.length;
    // Put the group's attachment atom at the placeholder so its outer bonds still lead there.
    const base = atoms.length;
    const indexOf = (k: number) => k === head ? i : base + k - (k > head ? 1 : 0);
    // (in a 3-D molecule the group's atoms keep their depths from its attachment atom's)
    const deep = depths.get(i);
    if (deep !== undefined) child.atoms.forEach((_, k) => { if (k !== head) depths.set(indexOf(k), deep + (child.depths ? child.depths[k] - child.depths[head] : 0)); });
    if (deep !== undefined && child.atoms.length > 1 && (!child.depths || child.depthsPart)) depthsPart = true;
    atoms[i] = { ...first, x: placeholder.x, y: placeholder.y, ...(placeholder.map ? { map: placeholder.map } : {}) };
    if (placeholder.charge) atoms[i].charge = (first.charge ?? 0) + placeholder.charge;
    // (the atom put in the placeholder's place is the one its id names now: a group around this one finds it)
    byId?.set(idOf[i], atoms[i]);
    const valence = parseInt(attachment?.mrvValence ?? '', 10);
    if (valence >= 0 && !(parseInt(attachment?.hydrogenCount ?? '', 10) >= 0)) {
      const used = bondSum(child.bonds, head) + bondSum(crossing, i);
      atoms[i].hCount = Math.max(0, valence - Math.ceil(used - 1e-6));
    }
    vals.delete(i);
    hTotal.delete(i);
    child.atoms.forEach((a, k) => {
      if (k !== head) atoms.push({ ...a, x: a.x + placeholder.x - first.x, y: a.y + placeholder.y - first.y });
    });
    for (const b of child.bonds) bonds.push({ ...b, a: indexOf(b.a), b: indexOf(b.b) });
    if (child.atoms.length > 1) addedAt.set(i, child.atoms.map((_, k) => indexOf(k)));
    unitsLeft += child.unitsLeft ?? 0;
    othersIn += child.otherGroups ?? 0;
    linkersLeft += child.linkersLeft ?? 0;
    for (const u of child.units ?? []) {
      if (units.length < MAX_REPEAT_UNITS) units.push({ ...u, atoms: u.atoms.map((k) => (k < 0 ? k : indexOf(k))) });
      else unitsLeft++;
    }
  }
  // expanded superatom groups and other sub-groups keep their atoms in a molecule of their own
  // (in plain CML, molecules inside those too, however deep, in the file's order: a list of those
  // still to read, not a call for each level. Marvin's hold a group's structure, read above)
  const inside = kids(m, 'molecule').reverse();
  for (let s = inside.pop(); s; s = inside.pop()) {
    const id = s.getAttribute('id') ?? '';
    if (contracted.has(id)) continue;
    addAtoms(s);
    addBonds(s);
    if (!mrv) for (const deeper of kids(s, 'molecule').reverse()) inside.push(deeper);
  }
  // Marvin's multiple groups (the count as the title) and repeat units (the label): the drawn unit's
  // atoms by their ids (ChemAxon, Marvin Documents format; RDKit's Marvin reader), one group's
  // molecule inside another's when they are nested
  let otherGroups = othersIn;
  // (an id that two molecules in this one both use is the atom of the nearest one round the group)
  const atomOf = (id: string, group: Element): number | undefined => {
    // bounded: 100 levels up
    if (repeated.has(id)) for (let e: Element | null = group, up = 0; e && up < 100; up++) { const k = ownIds.get(e)?.get(id); if (k !== undefined) return k; if (e === m) break; e = e.parentElement; }
    // (one used twice, and by none round the group: which atom is meant isn't known)
    return repeated.has(id) ? undefined : index.get(id);
  };
  // (a list of those still to read, as above, in the file's order)
  const grouped = kids(m, 'molecule').reverse();
  for (let s = grouped.pop(); s; s = grouped.pop()) {
    if (contracted.has(s.getAttribute('id') ?? '')) continue;
    const role = s.getAttribute('role');
    if (role === 'MultipleSgroup' || role === 'SruSgroup') {
      if (units.length >= MAX_REPEAT_UNITS) unitsLeft++;
      else units.push({ atoms: (s.getAttribute('atomRefs') ?? '').trim().split(/\s+/).filter(Boolean).flatMap((id) => { const k = atomOf(id, s); return k === undefined ? [-1] : addedAt.get(k) ?? [k]; }), label: s.getAttribute('title') ?? '', ...(role === 'MultipleSgroup' ? { multiple: true } : otherWay(s.getAttribute('connect')) ? { otherWay: true } : {}) });
    } else if (role && OTHER_SGROUP.test(role)) otherGroups++;
    for (const deeper of kids(s, 'molecule').reverse()) grouped.push(deeper);
  }
  // a superatom group shown expanded that names the parent's atoms (atomRefs) is put back as its label
  const expanded = mrv ? subs.filter((s) => s.getAttribute('role') === 'SuperatomSgroup' && s.getAttribute('atomRefs') && s.getAttribute('title'))
    .map((s) => ({ atoms: (s.getAttribute('atomRefs') ?? '').trim().split(/\s+/).map((r) => index.get(r) ?? -1).filter((k) => k >= 0), label: cmlLabel(s.getAttribute('title')!) })) : [];
  // (the bonds as they are now, groups and sub-groups added)
  const final = bondsByAtom(bonds);
  const sums = bondSums(bonds);
  const ownH = { near: nearBond, bonded: bondedAtoms(bonds, nearBond) };
  for (const [i, n] of hTotal) {
    // (a file written here before counted a hydrogen near this atom, on a hydrogen or partial bond, as its own: more than its valence takes)
    const all = drawnHydrogens({ atoms, bonds }, final, i), own = drawnHydrogens({ atoms, bonds }, final, i, ownH), a = atoms[i], z = elementNumber(a.sym) ?? 0;
    const near = own < all && hasImplicitH(z);
    // (an element with higher valences, phosphorus or sulfur, has two more or four more in them: any odd number too many is not its own, nor as many too many as there are hydrogens near it, the two of a chloride with two hydrogen bonds)
    const most = near ? (z === 8 && !a.charge && (final.get(i) ?? []).some((k) => bonds[k].dative && bonds[k].b === i) ? 0 : implicitHydrogens(z, sums.get(i) ?? 0, a.charge ?? 0, a.rad === 2 ? 1 : a.rad ? 2 : 0)) : n;
    const over = n - own - most, drawn = over > 0 && (z < 10 || z === 14 || over % 2 === 1 || over === all - own) ? all : own;
    atoms[i].hCount = Math.max(0, n - drawn);
    if (!mrv && !vals.has(i)) atoms[i].hCounted = true;
  }
  // CML's spinMultiplicity 1 is every ordinary atom's: it is a singlet only on a neutral carbon whose bonds and stated hydrogens use exactly two valences (:CH2), or three with no hydrogen where its bonds are aromatic (an N-heterocyclic carbene)
  // (or, in a file that gives spinMultiplicity to only some atoms of an element, any neutral C, Si,
  // N or P it marks that uses no more than a singlet's valence, its bonds to metals left out: spinOneIsSinglet)
  for (const i of singletMark) {
    const a = atoms[i];
    // (an unmarked atom of the same element beside it: the file marks only what it means)
    const some = !!a && spinless.has(a.sym);
    if (!a || a.label || a.charge || a.rad || (!some && !hTotal.has(i))) continue;
    const z = elementNumber(a.sym);
    const sum = sums.get(i) ?? 0;
    // (its double bonds to metals left out, a Fischer carbene's, of those bondSums counts: never a
    // dative or partial one, which it doesn't, and never a single one, which a saturated carbon on
    // two tin atoms has; outside review of #1078)
    const own = sum - (final.get(i) ?? []).reduce((t, k) => { const b = bonds[k]; const o = atoms[b.a === i ? b.b : b.a]; return t + (o && !b.hbond && !b.dative && b.order >= 2 && isMetal(elementNumber(o.sym) ?? 0) ? b.order : 0); }, 0);
    const used = sum + (a.hCount ?? 0);
    const stated = hTotal.has(i);
    // (with no hydrogens stated, an aromatic carbon is an N-heterocyclic carbene's only between two
    // N, O or S atoms, so a marked benzene CH is not one; review of the #1078 fixes)
    const heteroBetween = (final.get(i) ?? []).filter((k) => { const b = bonds[k]; return b.order === 1.5 && ['N', 'O', 'S'].includes(atoms[b.a === i ? b.b : b.a]?.sym ?? ''); }).length >= 2;
    if (spinOneIsSinglet(z, used, some ? own + (a.hCount ?? 0) : used, some, stated)
      // (an N-heterocyclic carbene's aromatic carbon, with no hydrogen stated or none left over)
      || (a.sym === 'C' && (stated ? a.hCount === 0 : some && heteroBetween) && (final.get(i) ?? []).some((k) => bonds[k].order === 1.5) && Math.abs(sum - 3) < 1e-6)) a.rad = 1;
  }
  hFromValence(atoms, bonds, new Map([...vals].filter(([i]) => !hTotal.has(i))));
  const mol: FMol = { atoms, bonds, ...(m.getAttribute('title') ? { name: m.getAttribute('title')! } : {}), ...(placeless ? { leftOut: placeless } : {}), ...(units.length ? { units } : {}), ...(unitsLeft ? { unitsLeft } : {}), ...(otherGroups ? { otherGroups } : {}), ...(linkersLeft ? { linkersLeft } : {}), ...(solid && depths.size && depths.size === atoms.length ? { depths: atoms.map((_, i) => depths.get(i)!), ...(depthsPart ? { depthsPart } : {}) } : {}) };
  return expanded.length ? contract(mol, clearOfUnits(expanded, units)) : mol;
}

function atomRows(arr: Element, list = kids(arr, 'atom')): Record<string, string>[] {
  return list.length
    ? list.map((a) => Object.fromEntries(Array.from(a.attributes).map((x) => [x.localName, x.value])))
    : arrayRows(arr);
}

/**
 * An atomArray or bondArray written as attribute arrays: one record per atom or bond, holding only
 * the entries each list has (a short list's missing ones are left out, not filled in: one long list
 * beside many short attributes would otherwise make rows × attributes entries; review of PR #1074).
 */
function arrayRows(arr: Element): Record<string, string>[] {
  const cols = Array.from(arr.attributes).map((x) => [x.localName, x.value.trim().split(/\s+/)] as const);
  const n = Math.max(0, maxOf(cols.map(([, v]) => v.length)));
  const rows: Record<string, string>[] = [];
  for (let i = 0; i < n; i++) rows.push({});
  for (const [k, v] of cols) for (let i = 0; i < v.length; i++) rows[i][k] = v[i];
  return rows;
}

/**
 * MRV text with Marvin's formatting codes taken out: a default {D font=SansSerif,size=18,bold}, a
 * list of settings by name, {fg=#000000,font=Helvetica} or {size=12}, and a style switched on or
 * off, {b}, {i}, {u}, {/b}. Braces that are the text's own, 13C{1H}, J{H=7}, {Boc}2O, are kept,
 * and in a document written here (`ours`), which writes the text as typed and no codes, every brace
 * is the text's own: "{b}" typed in a text box comes back as typed.
 */
const mrvText = (s: string, ours = false) => (ours ? s : s.replace(MRV_CODE, '')).replace(/\r\n?/g, '\n').trim();
// (the setting names Marvin writes in a text box's codes: font, size, fg and bg colors, style; one
// setting, then each further one after a comma, so a value, which holds no comma, can't hold the next
// setting's name too: the match takes time linear in the text, not exponential, on a code never closed)
const MRV_CODE = /\{(?:D\s[^{}]*|\/?(?:b|i|u|bold|italic|underline|sub|sup)|\s*(?:font|size|fg|bg|color|style)\s*=[^,{}]*(?:,\s*(?:font|size|fg|bg|color|style)\s*=[^,{}]*)*(?:,\s*)?)\}/gi;

/** A Marvin document (MRV) as a scene. */
export function readMrv(text: string): FScene | null {
  const doc = parseXml(text);
  if (!doc) return null;
  const scene: FScene = { mols: [], arrows: [], pluses: [], texts: [], unit: 1.54 };
  // (a document written here, which writeMrvFile marks so in its version)
  const ours = /generated by Chemweave/.test(doc.documentElement?.getAttribute('version') ?? '');
  // (one budget of atoms and bonds groups may add for the whole file, over every structure, as a
  // molfile's repeats have: a file of many structures each at its limit would be as large)
  const budget = groupBudget(ours);
  for (const cs of below(doc, 'MChemicalStruct')) {
    for (const el of kids(cs)) {
      if (el.localName === 'molecule') scene.mols.push(cmlMolecule(el, true, undefined, budget));
      else if (el.localName === 'reaction') {
        const lists: [string, FRole][] = [['reactantList', 'reactant'], ['agentList', 'agent'], ['productList', 'product']];
        for (const [list, role] of lists) for (const l of kids(el, list)) for (const m of kids(l, 'molecule')) scene.mols.push({ ...cmlMolecule(m, true, undefined, budget), role });
        for (const a of kids(el, 'arrow')) {
          const type = a.getAttribute('type') ?? 'DEFAULT';
          scene.arrows.push({ x1: num(a.getAttribute('x1')), y1: num(a.getAttribute('y1')), x2: num(a.getAttribute('x2')), y2: num(a.getAttribute('y2')),
            kind: type === 'RETROSYNTHETIC' ? 'retro' : type === 'EQUILIBRIUM' ? 'equilibrium' : type === 'RESONANCE' ? 'resonance' : 'synthesis' });
        }
      }
    }
  }
  const pts = (el: Element) => kids(el, 'MPoint').map((p) => ({ x: num(p.getAttribute('x')), y: num(p.getAttribute('y')) }));
  for (const s of below(doc, 'MReactionSign')) {
    const p = pts(s);
    if (p.length) scene.pluses.push({ x: p.reduce((t, q) => t + q.x, 0) / p.length, y: p.reduce((t, q) => t + q.y, 0) / p.length });
  }
  for (const t of below(doc, 'MTextBox')) {
    const field = kids(t, 'Field').find((f) => f.getAttribute('name') === 'text');
    const p = pts(t);
    const s = mrvText(field?.textContent ?? '', ours);
    if (!s || !p.length) continue;
    scene.texts.push({ x: p.reduce((u, q) => u + q.x, 0) / p.length, y: p.reduce((u, q) => u + q.y, 0) / p.length, text: s });
  }
  for (const pl of below(doc, 'MPolyline')) {
    const p = pts(pl);
    // a two-point line with a head is an arrow
    if (p.length === 2 && pl.getAttribute('headLength') !== null) scene.arrows.push({ x1: p[0].x, y1: p[0].y, x2: p[1].x, y2: p[1].y, kind: 'synthesis' });
  }
  return placeRepeatUnits(scene);
}

/** A CML file as a scene: its molecules and reactions. */
export function readCmlFile(text: string): FScene | null {
  const doc = parseXml(text);
  if (!doc) return null;
  // Chem4Word keeps its coordinates y downwards (as on its page), unlike CML's usual y upwards:
  // read the other way up, its wedges would show the other enantiomer (src/io/cml.ts reads them the same way)
  // (found from the namespaces the parsed file declares on its root or on a molecule, by a prefix or as the default
  // namespace, whichever quotes it writes them in: never from its text, where a comment could hold the words)
  const declares = (e: Element) => Array.from(e.attributes).some((x) => (x.name === 'xmlns' || x.name.startsWith('xmlns:')) && x.value.trim() === C4W_NS);
  // (decided for each molecule, from the nearest element declaring it, itself or one round it: a file
  // holding plain CML molecules beside Chem4Word ones turns only the Chem4Word ones over)
  // (a molecule's parts are read into it: one of them declaring it counts for the whole molecule)
  const c4wAt = (e: Element): boolean => { for (let x: Element | null = e; x; x = x.parentElement) if (declares(x)) return true; return below(e, 'molecule').some(declares); };
  const yDownOf = new Map<FMol, boolean>();
  const scene: FScene = { mols: [], arrows: [], pluses: [], texts: [], unit: 1.54 };
  const inReaction = new Set<Element>();
  const byId = new Map<string, FAtom>();
  for (const r of below(doc, 'reaction')) {
    const lists: [string, string, FRole][] = [['reactantList', 'reactant', 'reactant'], ['spectatorList', 'spectator', 'agent'], ['productList', 'product', 'product']];
    for (const [list, item, role] of lists) {
      for (const l of kids(r, list)) {
        for (const it of kids(l, item)) {
          for (const m of below(it, 'molecule')) {
            if (inReaction.has(m)) continue;
            for (const inner of below(m, 'molecule')) inReaction.add(inner);
            inReaction.add(m);
            const mol: FMol = { ...cmlMolecule(m, false, byId), role };
            yDownOf.set(mol, c4wAt(m));
            scene.mols.push(mol);
          }
        }
      }
    }
    // the reaction's atom map (cmlReact): each link joins a starting material atom to its product atom
    for (const map of kids(r, 'map')) {
      if ((map.getAttribute('fromType') ?? 'atom') !== 'atom' || (map.getAttribute('toType') ?? 'atom') !== 'atom') continue;
      kids(map, 'link').forEach((l, k) => {
        const n = parseInt(/(\d+)$/.exec(l.getAttribute('id') ?? '')?.[1] ?? '', 10) || k + 1;
        for (const ref of [l.getAttribute('from'), l.getAttribute('to')]) { const a = byId.get(ref ?? ''); if (a) a.map = n; }
      });
    }
  }
  for (const m of below(doc, 'molecule')) {
    if (inReaction.has(m)) continue;
    // a molecule inside another is one of its parts (read with it)
    if (m.parentElement?.localName === 'molecule') continue;
    const mol = cmlMolecule(m, false);
    // (one with no atom that has a place: those left out, its parts' too, are counted for the whole file)
    if (!mol.atoms.length) {
      if (mol.leftOut) scene.leftOut = (scene.leftOut ?? 0) + mol.leftOut;
      continue;
    }
    yDownOf.set(mol, c4wAt(m));
    scene.mols.push(mol);
  }
  const drawn = scene.mols.filter((m) => m.atoms.length);
  // every molecule Chem4Word's (or the file's root declares it): the whole scene is y downwards, its
  // arrows and text too; only some: those are turned over here, into the file's usual y upwards
  // (x3, y3 and z3 are places in space, not on a page: y upwards whoever wrote them, or the molecule is its mirror image)
  if (declares(doc.documentElement) || (drawn.length && drawn.every((m) => yDownOf.get(m)))) { scene.yDown = true; for (const m of drawn) if (m.depths) for (const a of m.atoms) a.y = -a.y; }
  else for (const m of drawn) if (yDownOf.get(m) && !m.depths) for (const a of m.atoms) a.y = -a.y;
  return placeRepeatUnits(scene);
}

// ---------------------------------------------------------------- JSON formats (KET, ChemDoodle)

interface KetPoint { x?: number; y?: number }

/** Plain text of a KET text node (old draft.js content, or the newer paragraphs). */
function ketText(n: Record<string, unknown>): { text: string; x: number; y: number } | null {
  const data = n.data as { content?: string; position?: KetPoint; pos?: KetPoint[] } | undefined;
  if (data?.content) {
    let text = '';
    try { text = ((JSON.parse(data.content) as { blocks?: { text?: string }[] }).blocks ?? []).map((b) => b.text ?? '').join('\n'); } catch { text = ''; }
    const p = data.pos?.length ? { x: data.pos.reduce((t, q) => t + (q.x ?? 0), 0) / data.pos.length, y: data.pos.reduce((t, q) => t + (q.y ?? 0), 0) / data.pos.length } : { x: data.position?.x ?? 0, y: data.position?.y ?? 0 };
    return text.trim() ? { text: text.trim(), ...p } : null;
  }
  const paras = n.paragraphs as { parts?: { text?: string }[] }[] | undefined;
  const box = n.boundingBox as { x?: number; y?: number; width?: number; height?: number } | undefined;
  if (paras && box) {
    const text = paras.map((p) => (p.parts ?? []).map((q) => q.text ?? '').join('')).join('\n').trim();
    // the box's corner is its top left, y upwards
    return text ? { text, x: (box.x ?? 0) + (box.width ?? 0) / 2, y: (box.y ?? 0) - (box.height ?? 0) / 2 } : null;
  }
  return null;
}

/** A Ketcher KET file as a scene. */
export function readKet(text: string): FScene | null {
  let j: Record<string, unknown>;
  try { j = JSON.parse(text); } catch { return null; }
  const root = j?.root as { nodes?: Record<string, unknown>[] } | undefined;
  if (!root || !Array.isArray(root.nodes)) return null;
  const scene: FScene = { mols: [], arrows: [], pluses: [], texts: [], unit: 1 };
  for (const n of root.nodes) {
    const ref = n.$ref as string | undefined;
    if (ref) {
      const m = j[ref] as { type?: string; atoms?: Record<string, unknown>[]; bonds?: Record<string, unknown>[]; sgroups?: Record<string, unknown>[] } | undefined;
      if (!m || m.type !== 'molecule') continue;
      // (Ketcher's explicitValence: the atom's whole valence; -1 is "not set", 0 a valence of zero (review F8a-R09))
      const vals = new Map<number, number>();
      const atoms: FAtom[] = (m.atoms ?? []).map((a, i) => {
        const loc = (a.location as number[] | undefined) ?? [0, 0, 0];
        let sym = (a.label as string | undefined) ?? 'C';
        if (a.type === 'rg-label') { const refs = (a.$refs as string[] | undefined) ?? []; sym = refs.length ? 'R' + refs[0].replace(/^rg-?/, '') : 'R'; }
        // an atom list is shown by its first element, and said; a NOT list can't be, so its text is the atom's label
        // (elements that aren't a list of names, such as one string, are read as an empty list, not stopped on)
        const els = a.type === 'atom-list' && Array.isArray(a.elements) ? (a.elements as unknown[]).filter((e): e is string => typeof e === 'string') : [];
        const f: FAtom = { ...(a.type === 'atom-list' ? atomListAtom(els, a.notList === true) : { sym }), x: loc[0] ?? 0, y: loc[1] ?? 0 };
        // (an alias is the atom's label, as a molfile's is: D and T are the hydrogen isotopes, and an alias that is the atom's own element is no label)
        if (typeof a.alias === 'string' && a.alias) aliasAtom(f, a.alias);
        if (typeof a.charge === 'number' && a.charge) f.charge = a.charge;
        // (an alias of D or T is the atom's mass: an isotope given for its label's element, 13 for a carbon, is not hydrogen's)
        if (typeof a.isotope === 'number' && a.isotope && a.alias !== 'D' && a.alias !== 'T') f.iso = a.isotope;
        if (typeof a.radical === 'number' && a.radical) f.rad = a.radical;
        // (a map number is a positive whole number, as the molfile readers take it: -1 or 1.5 would give no colour in tint mode)
        if (typeof a.mapping === 'number' && Number.isInteger(a.mapping) && a.mapping > 0) f.map = a.mapping;
        if (typeof a.explicitValence === 'number' && a.explicitValence >= 0) vals.set(i, a.explicitValence);
        // Ketcher's enhanced stereo label: abs, &1 (and), or1
        const sl = /^(abs|&|and|or)(\d*)$/i.exec(typeof a.stereoLabel === 'string' ? a.stereoLabel : '');
        if (sl) f.enh = sl[1].toLowerCase() === 'abs' ? { type: 'abs' } : { type: sl[1].toLowerCase() === 'or' ? 'or' : 'and', group: parseInt(sl[2], 10) || 1 };
        fixHydrogenIsotopes(f);
        return f;
      });
      const bonds: FBond[] = [];
      for (const b of m.bonds ?? []) {
        const [p, q] = (b.atoms as number[] | undefined) ?? [];
        const f = bondOf(p, q, (b.type as number | undefined) ?? 1, (b.stereo as number | undefined) ?? 0, false);
        if (f && atoms[f.a] && atoms[f.b]) bonds.push(f);
      }
      hFromValence(atoms, bonds, vals);
      // (Ketcher's expanded: true, a group shown with its atoms, keeps them)
      const sup = (m.sgroups ?? []).filter((s) => s.type === 'SUP').map((s) => ({ atoms: (s.atoms as number[] | undefined) ?? [], label: (s.name as string | undefined) ?? '', ...(s.expanded === true ? { expanded: true } : {}) }));
      // (Ketcher's multiple groups and repeat units: the drawn unit's atoms, with its count, mul, or its label, subscript)
      // (as many as a drawing takes, as readMol reads a Marvin file's: the rest are counted for the note)
      const repeats = (Array.isArray(m.sgroups) ? m.sgroups : []).filter((s) => s?.type === 'MUL' || s?.type === 'SRU');
      const unitsLeft = Math.max(0, repeats.length - MAX_REPEAT_UNITS);
      const units = repeats.slice(0, MAX_REPEAT_UNITS).map((s): RepeatUnit => ({
        atoms: Array.isArray(s.atoms) ? (s.atoms as unknown[]).map((k) => (Number.isInteger(k) ? k as number : -1)) : [],
        ...(s.type === 'MUL' ? { label: String(s.mul ?? ''), multiple: true } : { label: typeof s.subscript === 'string' ? s.subscript : '', ...(otherWay(s.connectivity) ? { otherWay: true } : {}) }),
      }));
      const otherGroups = (Array.isArray(m.sgroups) ? m.sgroups : []).filter((s) => OTHER_KET_GROUPS.has(String(s?.type))).length;
      scene.mols.push(contract({ atoms, bonds, ...(units.length ? { units } : {}), ...(unitsLeft ? { unitsLeft } : {}), ...(otherGroups ? { otherGroups } : {}) }, clearOfUnits(sup, units), false, false));
    } else if (n.type === 'arrow') {
      const d = n.data as { mode?: string; pos?: KetPoint[] } | undefined;
      const [p, q] = d?.pos ?? [];
      if (!p || !q) continue;
      const mode = d?.mode ?? '';
      scene.arrows.push({ x1: p.x ?? 0, y1: p.y ?? 0, x2: q.x ?? 0, y2: q.y ?? 0,
        kind: mode === 'retrosynthetic' ? 'retro' : mode.startsWith('equilibrium') || mode.startsWith('unbalanced-equilibrium') ? 'equilibrium' : mode === 'both-ends-filled-triangle' ? 'resonance' : 'synthesis' });
    } else if (n.type === 'plus') {
      const loc = (n.location as number[] | undefined) ?? [0, 0];
      scene.pluses.push({ x: loc[0] ?? 0, y: loc[1] ?? 0 });
    } else if (n.type === 'text') {
      const t = ketText(n);
      if (t) scene.texts.push(t);
    }
  }
  return placeRepeatUnits(scene);
}

/** A ChemDoodle JSON file as a scene. */
export function readChemDoodleJson(text: string): FScene | null {
  let j: { m?: { a?: Record<string, unknown>[]; b?: Record<string, unknown>[] }[]; s?: Record<string, unknown>[] };
  try { j = JSON.parse(text); } catch { return null; }
  if (!j || typeof j !== 'object') return null;
  const scene: FScene = { mols: [], arrows: [], pluses: [], texts: [], yDown: true, unit: 20 };
  for (const m of j.m ?? []) {
    const atoms: FAtom[] = (m.a ?? []).map((a) => {
      const f: FAtom = { sym: typeof a.l === 'string' ? a.l : typeof a.l === 'number' ? SYMBOLS[a.l] || 'C' : 'C', x: Number(a.x) || 0, y: Number(a.y) || 0 };
      if (typeof a.c === 'number' && a.c) f.charge = a.c;
      if (typeof a.m === 'number' && a.m > 0) f.iso = a.m;
      if (typeof a.r === 'number' && a.r) f.rad = a.r === 1 ? 2 : a.r === 2 ? 3 : undefined;
      if (!f.rad) delete f.rad;
      // (this program's own mark on a label that spells an element's symbol: Ar for aryl, not argon)
      if (a.chemweaveLabel === true && typeof a.l === 'string') f.label = true;
      // (h: the implicit hydrogen count, when stated; -1 or none leaves it to the rule)
      if (typeof a.h === 'number' && a.h >= 0) f.hCount = a.h;
      fixHydrogenIsotopes(f);
      return f;
    });
    const bonds: FBond[] = [];
    for (const b of m.b ?? []) {
      const p = Number(b.b), q = Number(b.e);
      if (!atoms[p] || !atoms[q]) continue;
      const o = typeof b.o === 'number' ? b.o : 1;
      const f: FBond = { a: p, b: q, order: o === 2 ? 2 : o === 3 ? 3 : o === 1.5 ? 1.5 : o === 0.5 ? 0.5 : 1 };
      if (o === 0) f.dative = true;
      // (on any order, as the writer below marks it: 'ambiguous' on a double bond is a crossed one, the double bond with either stereo, and a
      // wedge or hash kept on a double bond comes back as it went out)
      f.stereo = b.s === 'protruding' ? 'wedge' : b.s === 'recessed' ? 'hash' : b.s === 'ambiguous' ? 'wavy' : undefined;
      if (!f.stereo) delete f.stereo;
      bonds.push(f);
    }
    scene.mols.push({ atoms, bonds });
  }
  for (const s of j.s ?? []) {
    if (s.t !== 'Line' || !s.a) continue;
    const a = String(s.a);
    scene.arrows.push({ x1: Number(s.x1) || 0, y1: Number(s.y1) || 0, x2: Number(s.x2) || 0, y2: Number(s.y2) || 0,
      kind: a === 'retrosynthetic' ? 'retro' : a === 'equilibrium' ? 'equilibrium' : a === 'resonance' ? 'resonance' : 'synthesis' });
  }
  return scene;
}

/** The formats whose molecules can hold their stereochemistry in 3-D places alone, for flattenScene (a molfile's and an SD file's text is laid out flat before it is read: flattenFile). */
export const SOLID_FORMATS: readonly ChemFormat[] = ['rxn', 'cml', 'mrv'];

/** A molecule of an RXN file with its text, where it is 3-D (is3D). */
const solidText = (lines: string[]): Pick<FMol, 'asMolfile'> => { const t = lines.join('\n'); return is3D(t) ? { asMolfile: t } : {}; };

/** What a 3-D molecule of a CML or Marvin file is as a molfile for the engine; null for one holding what the engine would not keep (flatten3D refuses the same in a molfile). */
function solidMolfile(m: FMol, depths: number[]): string | null {
  // (a repeat group too, whose brackets the engine would not keep: placeRepeatUnits has made it `repeats` by now)
  if (m.depthsPart || m.repeats?.length || m.unitsLeft || m.atoms.some((a) => a.label || a.list || a.query || elementNumber(a.sym) === undefined) || m.bonds.some((b) => b.query || b.endpts || b.hbond || b.look || ![1, 1.5, 2, 3].includes(b.order)) || m.units?.length || m.otherGroups || m.linkersLeft) return null;
  const [atoms, bonds, extra] = ctabOf([m]);
  return v3000Molfile(['', molProgramLine('3D'), ''], atoms.map((a, i) => ({ ...a, z: depths[i] })), bonds, extra);
}

/**
 * A scene read from a file (SOLID_FORMATS) with each 3-D molecule laid out flat by the engine, its
 * stereochemistry read from the geometry, as an opened molfile is (flatten3D): its x-y projection
 * alone would lose it. A flat molecule stays as it is. `failed`: how many the engine couldn't lay
 * out, left as their projection.
 */
export async function flattenScene(scene: FScene, flatten: (molblock: string) => Promise<Flattened>): Promise<{ scene: FScene; failed: number }> {
  let failed = 0;
  const mols: FMol[] = [], laid = new Set<number>();
  // (a molecule with all its atoms at one depth is flat; so is a drawing with wedges and a little noise in z: as is3D has it)
  const flatAlready = (m: FMol): boolean => {
    if (m.asMolfile) return false;
    if (!m.depths) return true;
    const range = maxOf(m.depths) - minOf(m.depths);
    return !(range > FLAT_Z) || (range < 1 && m.bonds.some((b) => b.stereo === 'wedge' || b.stereo === 'hash' || (b.stereo === 'wavy' && b.order === 1)));
  };
  const flats = scene.mols.map(flatAlready);
  const usual = median(scene.mols.filter((_, i) => flats[i]).flatMap(bondLengths));
  for (const [i, m] of scene.mols.entries()) {
    const { asMolfile, depths, depthsPart: _part, ...plain } = m;
    if (flats[i]) { mols.push(depths ? plain : m); continue; }
    // (a page's y downwards turned upwards for the engine, whose layout is turned back below)
    const up = scene.yDown ? -1 : 1;
    const block = asMolfile ?? solidMolfile(up < 0 ? { ...m, atoms: m.atoms.map((a) => ({ ...a, y: -a.y })) } : m, depths!);
    if (block === null) {
      failed++;
      mols.push(plain);
      continue;
    }
    const f = await flatten(block);
    if (f.failed) failed++;
    const flat = f.flattened ? molAt(f.molblock.split(/\r\n?|\n/), 0)?.mol : undefined;
    if (!flat?.atoms.length) { mols.push(plain); continue; }
    // (at the size of the file's flat structures, and where the molecule stood: the engine's layout is round 0, 0)
    const own = median(bondLengths(flat)), k = usual && own ? usual / own : 1;
    for (const a of flat.atoms) { a.x *= k; a.y *= k * up; }
    const was = molBox(m), now = molBox(flat);
    laid.add(mols.length);
    const dx = (was.x1 + was.x2 - now.x1 - now.x2) / 2, dy = (was.y1 + was.y2 - now.y1 - now.y2) / 2;
    mols.push({ ...flat, atoms: flat.atoms.map((a) => ({ ...a, x: a.x + dx, y: a.y + dy })), ...(m.name ? { name: m.name } : {}), ...(m.role ? { role: m.role } : {}), ...(m.leftOut ? { leftOut: m.leftOut } : {}) });
  }
  const out = { ...scene, mols };
  return { scene: laid.size ? spreadOut(out, laid, usual || 1.5) : out, failed };
}

/** The lengths of a molecule's bonds in its own units. */
const bondLengths = (m: FMol): number[] => m.bonds.map((b) => Math.hypot(m.atoms[b.a].x - m.atoms[b.b].x, m.atoms[b.a].y - m.atoms[b.b].y)).filter((l) => l > 1e-6);

/**
 * A scene with room for the molecules `laid` out flat, which are wider than the view along one axis
 * they replace: from left to right, one that would lie on a molecule, an arrow or a plus moves
 * right, and what stands right of it by as much. A scene where none does stays as it is.
 */
function spreadOut(scene: FScene, laid: ReadonlySet<number>, bond: number): FScene {
  type Item = { box: ReturnType<typeof molBox>; flat: boolean; solid: boolean; move: (dx: number) => void };
  const items: Item[] = [
    // (with its repeat groups' brackets, which move with it; one with no atoms takes no room)
    ...scene.mols.map((m, i) => ({ box: boxWithBrackets(m), flat: laid.has(i), solid: m.atoms.length > 0, move: (dx: number) => {
      const moved = m.repeats?.map((r) => ({ ...r, brackets: r.brackets.map(([x1, y1, x2, y2]): [number, number, number, number] => [x1 + dx, y1, x2 + dx, y2]) }));
      scene.mols[i] = { ...m, atoms: m.atoms.map((a) => ({ ...a, x: a.x + dx })), ...(moved ? { repeats: moved } : {}) };
    } })),
    ...scene.arrows.map((a, i) => ({ box: { x1: Math.min(a.x1, a.x2), y1: Math.min(a.y1, a.y2), x2: Math.max(a.x1, a.x2), y2: Math.max(a.y1, a.y2) }, flat: false, solid: true, move: (dx: number) => { scene.arrows[i] = { ...a, x1: a.x1 + dx, x2: a.x2 + dx }; } })),
    ...scene.pluses.map((p, i) => ({ box: { x1: p.x, y1: p.y, x2: p.x, y2: p.y }, flat: false, solid: true, move: (dx: number) => { scene.pluses[i] = { ...p, x: p.x + dx }; } })),
    ...scene.texts.map((t, i) => ({ box: { x1: t.x, y1: t.y, x2: t.x, y2: t.y }, flat: false, solid: false, move: (dx: number) => { scene.texts[i] = { ...t, x: t.x + dx }; } })),
  ];
  // (a drawing of thousands of pieces is left as it is: each is measured against every one before it)
  if (items.length > 2000) return scene;
  scene = { ...scene, mols: [...scene.mols], arrows: [...scene.arrows], pluses: [...scene.pluses], texts: [...scene.texts] };
  items.sort((p, q) => p.box.x1 + p.box.x2 - q.box.x1 - q.box.x2);
  const least = bond / 2, placed: Item[] = [];
  let by = 0;
  for (const it of items) {
    if (it.solid) for (const p of placed) {
      if ((p.flat || it.flat) && p.box.y1 < it.box.y2 + least && it.box.y1 < p.box.y2 + least && p.box.x2 + least > it.box.x1 + by) by = Math.max(by, p.box.x2 + bond - it.box.x1);
    }
    if (by) { it.move(by); it.box = { ...it.box, x1: it.box.x1 + by, x2: it.box.x2 + by }; }
    if (it.solid) placed.push(it);
  }
  return scene;
}

/** Any of the files above as a scene, or null when it can't be read. */
export function readScene(format: ChemFormat, text: string): FScene | null {
  return withQueryCounts(readSceneOf(format, text));
}

function readSceneOf(format: ChemFormat, text: string): FScene | null {
  switch (format) {
    case 'mol': { const m = readMolfile(text); return m ? { mols: [m], arrows: [], pluses: [], texts: [], unit: 1.5 } : null; }
    case 'sdf': { const ms = readSdfMols(text); return ms.length ? { mols: ms, arrows: [], pluses: [], texts: [], unit: 1.5, groupsPerMol: true } : null; }
    case 'rxn': { const r = readRxnFile(text); return r ? { ...r, groupsPerMol: true } : null; }
    case 'mrv': return withLeftOut(readMrv(text));
    case 'ket': return readKet(text);
    case 'cml': return withLeftOut(readCmlFile(text));
    case 'cdjson': return readChemDoodleJson(text);
  }
}

/** A scene with the atoms its molecules left out (no place in the file) counted for the whole file. */
function withLeftOut(s: FScene | null): FScene | null {
  const n = s ? s.mols.reduce((t, m) => t + (m.leftOut ?? 0), (s.leftOut ?? 0)) : 0;
  return s && n ? { ...s, leftOut: n } : s;
}

/** How many of a file's atoms and bonds a drawing can't hold as they are (see queryNotes). */
export type QueryCounts = Pick<FScene, 'queryAtoms' | 'queryNotLists' | 'queryEmptyLists' | 'queryProps' | 'queryBonds' | 'queryRings' | 'queryElementLists' | 'queryRepeats' | 'queryGroups' | 'queryJoins' | 'queryAliases' | 'queryLinkers' | 'cutLabels' | 'farPlaces'>;

/** A molecule's atom lists and query bonds added to `into` (every reader's count goes through this one). */
export function countQueries(m: FMol, into: QueryCounts): QueryCounts {
  for (const a of m.atoms) {
    if (a.list === true) into.queryAtoms = (into.queryAtoms ?? 0) + 1;
    else if (a.list === 'not') into.queryNotLists = (into.queryNotLists ?? 0) + 1;
    else if (a.list === 'empty') into.queryEmptyLists = (into.queryEmptyLists ?? 0) + 1;
    if (a.query) into.queryProps = (into.queryProps ?? 0) + 1;
    if (a.cut) into.cutLabels = (into.cutLabels ?? 0) + 1;
    if (a.unread) into.queryAliases = (into.queryAliases ?? 0) + 1;
  }
  for (const b of m.bonds) {
    if (b.query) into.queryBonds = (into.queryBonds ?? 0) + 1;
    if (b.topo) into.queryRings = (into.queryRings ?? 0) + 1;
  }
  if (m.topoLeft) into.queryRings = (into.queryRings ?? 0) + m.topoLeft;
  if (m.unitsLeft) into.queryRepeats = (into.queryRepeats ?? 0) + m.unitsLeft;
  const ways = m.repeats?.filter((r) => r.otherWay).length;
  if (ways) into.queryJoins = (into.queryJoins ?? 0) + ways;
  if (m.otherGroups) into.queryGroups = (into.queryGroups ?? 0) + m.otherGroups;
  if (m.linkersLeft) into.queryLinkers = (into.queryLinkers ?? 0) + m.linkersLeft;
  return into;
}

/** One set of counts added to another (a batch of files). */
export function addQueryCounts(into: QueryCounts, from: QueryCounts): QueryCounts {
  for (const k of ['queryAtoms', 'queryNotLists', 'queryEmptyLists', 'queryProps', 'queryBonds', 'queryRings', 'queryElementLists', 'queryRepeats', 'queryGroups', 'queryJoins', 'queryAliases', 'queryLinkers', 'cutLabels', 'farPlaces'] as const) if (from[k]) into[k] = (into[k] ?? 0) + from[k]!;
  return into;
}

/** A scene with its atom lists and query bonds counted for the whole file. */
function withQueryCounts(s: FScene | null): FScene | null {
  if (!s) return s;
  const n: QueryCounts = {};
  for (const m of s.mols) countQueries(m, n);
  return Object.keys(n).length ? { ...s, ...n } : s;
}

/** The same notes for molfiles' text (a paste), reading each as the drawing will; a molfile that can't be read says nothing. */
export function molfileQueryNotes(molblocks: readonly string[]): string[] {
  const total: QueryCounts = {};
  for (const mb of molblocks) {
    let m: FMol | null = null;
    try { m = readMolfile(mb); } catch { m = null; }
    if (m) countQueries(m, total);
  }
  return queryNotes(total);
}

/**
 * What a file's atom lists and query bonds became when it was read, as notes ("2 atom lists were
 * read as their first element"): a drawing has no list of elements for an atom and no bond that
 * means "single or double", so each atom list is its first element, a NOT list keeps its text as a
 * label, a list of no elements is A (any atom), and each query bond is a single bond (the narrowing is
 * deliberate, so the reading says so); and how many over-long atom labels were cut. Empty when the file has none.
 */
export function queryNotes(s: QueryCounts): string[] {
  const a = s.queryAtoms ?? 0, not = s.queryNotLists ?? 0, none = s.queryEmptyLists ?? 0, q = s.queryProps ?? 0, b = s.queryBonds ?? 0, tp = s.queryRings ?? 0, cd = s.queryElementLists ?? 0, rp = s.queryRepeats ?? 0, og = s.queryGroups ?? 0, way = s.queryJoins ?? 0, al = s.queryAliases ?? 0, lk = s.queryLinkers ?? 0, cut = s.cutLabels ?? 0;
  return [
    ...(a ? [`${a} atom list${a === 1 ? ' was' : 's were'} read as ${a === 1 ? 'its first element' : 'their first element'} (a drawing has no list of elements for an atom)`] : []),
    ...(not ? [`${not} NOT atom list${not === 1 ? ' was' : 's were'} kept as text`] : []),
    ...(none ? [`${none} empty atom list${none === 1 ? ' was' : 's were'} read as A, any atom`] : []),
    ...(q ? [`${q} query atom${q === 1 ? ' was' : 's were'} read as ${q === 1 ? 'a plain atom' : 'plain atoms'} (a drawing has no query atom properties)`] : []),
    ...(b ? [`${b} query bond${b === 1 ? ' was' : 's were'} read as ${b === 1 ? 'a single bond' : 'single bonds'} (single or double, single or aromatic, double or aromatic, or any bond: a drawing has no such bond)`] : []),
    ...(tp ? [`${tp} bond${tp === 1 ? '' : 's'} marked as in a ring or not in a ring ${tp === 1 ? 'was' : 'were'} read without the mark (a drawing has no such query)`] : []),
    ...(cd ? [`${cd} ChemDraw element list${cd === 1 ? ' was' : 's were'} read as ${cd === 1 ? 'a plain label or atom' : 'plain labels or atoms'} (a drawing has no list of elements for an atom)`] : []),
    ...(cut ? [`${cut} atom label${cut === 1 ? ' was' : 's were'} longer than ${MAX_CML_LABEL} characters and ${cut === 1 ? 'was' : 'were'} cut`] : []),
    ...(rp === 1 ? ['1 repeat group was read as one unit, without its brackets and its count or label (its atoms could not be bracketed on their own, it is joined to the rest by other than two bonds, or the file lists it wrongly): check the formula'] : []),
    ...(rp > 1 ? [`${rp} repeat groups were read as one unit each, without their brackets and their counts or labels (their atoms could not be bracketed on their own, they are joined to the rest by other than two bonds, or the file lists them wrongly): check the formula`] : []),
    ...(og ? [`${og} copolymer, modification or other bracketed group${og === 1 ? ' was' : 's were'} read as ${og === 1 ? 'its' : 'their'} atoms alone, without ${og === 1 ? 'its' : 'their'} brackets and type (a drawing has no such group)`] : []),
    ...(way ? [`${way} repeat unit${way === 1 ? '' : 's'} joined head-to-head, or either way around, ${way === 1 ? 'was' : 'were'} read as head-to-tail (a drawing's brackets don't say which)`] : []),
    ...(al ? [`${al} atom${al === 1 ? '' : 's'} with an alias that can't be read as chemistry ${al === 1 ? 'is' : 'are'} shown as that text, so ${al === 1 ? 'it is' : 'they are'} not in the formula`] : []),
    ...(lk ? [`${lk} contracted group${lk === 1 ? '' : 's'} ${lk === 1 ? 'was' : 'were'} read as ${lk === 1 ? 'its label' : 'their labels'}, without the isotopes, radicals or atom map numbers inside (expand ${lk === 1 ? 'it' : 'them'} in the program that wrote the file to keep them)`] : []),
    ...(s.farPlaces ? [`something in the file was ${FAR_NOTE}`] : []),
  ];
}

/** queryNotes as one sentence ('' when there is nothing to say), as a cell's reading says it. */
export function queryNoteText(s: QueryCounts): string {
  const told = queryNotes(s);
  return told.length ? `${told.join('; ').replace(/^./, (c) => c.toUpperCase())}.` : '';
}

/**
 * What drawing a typed or pasted structure leaves out or narrows, as sentences: its CXSMILES's link nodes,
 * S-groups ... (`text`), and the atom lists and query bonds of the molfile drawn for it (`molblock`),
 * an any-bond drawn as a single bond among them. Empty when nothing is.
 */
export function drawnLeftOut(text: string, molblock: string): string[] {
  const query: QueryCounts = {};
  let m: FMol | null = null;
  try { m = readMolfile(molblock); } catch { /* (not drawn either) */ }
  if (m) countQueries(m, query);
  return [cxLeftOutNote(text), queryNoteText(query)].filter(Boolean);
}

// ---------------------------------------------------------------- scene → drawing

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };

/** A molecule's box in its own units. */
function molBox(m: FMol): { x1: number; y1: number; x2: number; y2: number } {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const a of m.atoms) { x1 = Math.min(x1, a.x); y1 = Math.min(y1, a.y); x2 = Math.max(x2, a.x); y2 = Math.max(y2, a.y); }
  return m.atoms.length ? { x1, y1, x2, y2 } : { x1: 0, y1: 0, x2: 0, y2: 0 };
}

/** The same with the brackets of its repeat groups, which reach past its atoms: another molecule inside them would be read as repeated too. */
function boxWithBrackets(m: FMol): ReturnType<typeof molBox> {
  const b = molBox(m);
  for (const r of m.repeats ?? []) for (const [x1, y1, x2, y2] of r.brackets) { b.x1 = Math.min(b.x1, x1, x2); b.y1 = Math.min(b.y1, y1, y2); b.x2 = Math.max(b.x2, x1, x2); b.y2 = Math.max(b.y2, y1, y2); }
  return b;
}

/**
 * A bracket moved nearer its molecule, where it is farther than `out` from every atom, and cut where it reaches farther past the
 * molecule's box. It keeps its slant (a slanted chain's stands across the chain) and its side of the atoms.
 */
function bracketNear(m: FMol, [x1, y1, x2, y2]: [number, number, number, number], out: number): [number, number, number, number] {
  const long = Math.hypot(x2 - x1, y2 - y1);
  if (!long) return [x1, y1, x2, y2];
  const ux = (x2 - x1) / long, uy = (y2 - y1) / long, off = m.atoms.map((a) => (a.y - y1) * ux - (a.x - x1) * uy);
  const by = minOf(off) > out ? minOf(off) - out : maxOf(off) < -out ? maxOf(off) + out : 0;
  const x = x1 - by * uy, y = y1 + by * ux, b = molBox(m);
  // how much of it, from 0 to `long` along it, is within the box and `out` round it
  let from = 0, to = long;
  for (const [at, step, lo, hi] of [[x, ux, b.x1 - out, b.x2 + out], [y, uy, b.y1 - out, b.y2 + out]]) {
    if (Math.abs(step) < 1e-9) continue;
    const p = (lo - at) / step, q = (hi - at) / step;
    from = Math.max(from, Math.min(p, q));
    to = Math.min(to, Math.max(p, q));
  }
  if (from >= to) { from = 0; to = long; }
  return [x + from * ux, y + from * uy, x + to * ux, y + to * uy];
}

/**
 * A reaction with no arrow of its own (an RXN file): its starting materials in a row with + signs,
 * an arrow with the agents over it, then the products, in the file's units with y upwards.
 */
function layOutReaction(scene: FScene, unit: number): void {
  const gap = unit * 1.2;
  // (a molecule at a larger scale than the rest has its brackets as far out as its own bonds are long: drawn in to where the
  // arrow and the + signs, set out by the scene's bond length, still reach the molecule itself)
  for (const m of scene.mols) {
    if (m.atoms.length) for (const r of m.repeats ?? []) r.brackets = r.brackets.map((k) => bracketNear(m, k, 1.5 * unit));
  }
  const moveTo = (m: FMol, left: number, midY: number) => {
    const b = boxWithBrackets(m);
    const dx = left - b.x1, dy = midY - (b.y1 + b.y2) / 2;
    for (const a of m.atoms) { a.x += dx; a.y += dy; }
    for (const r of [...m.repeats ?? [], ...m.groups ?? []]) r.brackets = r.brackets.map(([x1, y1, x2, y2]) => [x1 + dx, y1 + dy, x2 + dx, y2 + dy]);
    return b.x2 - b.x1;
  };
  let x = 0;
  const row = (role: FRole) => {
    scene.mols.filter((m) => m.role === role).forEach((m, i) => {
      if (i) { x += gap * 0.6; scene.pluses.push({ x, y: 0 }); x += gap * 0.6; }
      x += moveTo(m, x, 0) + (m.atoms.length === 1 ? unit * 0.6 : 0);
    });
  };
  row('reactant');
  x += gap;
  const tail = x;
  let ax = tail + gap * 0.5;
  for (const m of scene.mols.filter((q) => q.role === 'agent')) {
    const b = boxWithBrackets(m);
    const h = b.y2 - b.y1;
    ax += moveTo(m, ax, unit * 0.8 + h / 2) + gap * 0.5;
  }
  const head = Math.max(tail + unit * 3, ax);
  scene.arrows.push({ x1: tail, y1: 0, x2: head, y2: 0, kind: 'synthesis' });
  x = head + gap;
  row('product');
  // (the molecules beside the reaction, below it as they stand to one another, where one of them would be in it)
  const boxes = (role: boolean) => scene.mols.filter((m) => !!m.role === role && m.atoms.length).map(boxWithBrackets);
  const beside = boxes(false), own = boxes(true);
  if (!beside.length || !own.length) return;
  const x1 = minOf(own.map((b) => b.x1)), x2 = Math.max(x, maxOf(own.map((b) => b.x2))), y1 = Math.min(0, minOf(own.map((b) => b.y1))), y2 = Math.max(0, maxOf(own.map((b) => b.y2)));
  // (farther below or above the arrow than what is read as its conditions stands)
  const clear = 2.5 * unit;
  if (!beside.some((b) => b.x1 < x2 + gap && b.x2 > x1 - gap && b.y1 < y2 + clear && b.y2 > y1 - clear)) return;
  const dx = x1 - minOf(beside.map((b) => b.x1)), dy = y1 - clear - maxOf(beside.map((b) => b.y2));
  for (const m of scene.mols) {
    if (m.role) continue;
    for (const a of m.atoms) { a.x += dx; a.y += dy; }
    for (const r of [...m.repeats ?? [], ...m.groups ?? []]) r.brackets = r.brackets.map(([p, q, s, t]) => [p + dx, q + dy, s + dx, t + dy]);
  }
}

/**
 * A reaction with no arrow whose molecules stand where they were drawn: the arrow (and + signs) put
 * in the gaps, the molecules left where they are. False, with nothing changed, when the starting
 * materials don't all stand left of the products with room for an arrow and its agents between,
 * or they don't stand in a row (one well above another).
 */
function arrowBetween(scene: FScene, unit: number): boolean {
  const boxes = (role: FRole) => scene.mols.filter((m) => m.role === role && m.atoms.length).map(molBox).sort((a, b) => a.x1 - b.x1);
  const r = boxes('reactant'), p = boxes('product'), a = boxes('agent');
  if (!r.length || !p.length) return false;
  const gap = unit * 1.2;
  const tail = maxOf(r.map((b) => b.x2)) + gap, head = minOf(p.map((b) => b.x1)) - gap;
  if (head - tail < unit || a.some((b) => b.x1 < tail || b.x2 > head)) return false;
  const all = [...r, ...p];
  const y = (minOf(all.map((b) => b.y1)) + maxOf(all.map((b) => b.y2))) / 2;
  // (in a row: the arrow's line passes by each of them, or its step would lose them; else arrowAcross)
  if (all.some((b) => y < b.y1 - unit || y > b.y2 + unit)) return false;
  scene.arrows.push({ x1: tail, y1: y, x2: head, y2: y, kind: 'synthesis' });
  for (const row of [r, p]) {
    for (let i = 1; i < row.length; i++) if (row[i].x1 > row[i - 1].x2) scene.pluses.push({ x: (row[i - 1].x2 + row[i].x1) / 2, y });
  }
  return true;
}

/**
 * Whether a reaction's molecules have places worth keeping: not every atom at 0, 0 (a file made
 * from SMILES, with no drawing), and no two molecules on top of one another, nor a molecule's
 * atoms all on one spot.
 */
function usablePlaces(scene: FScene): boolean {
  const ms = scene.mols.filter((m) => m.atoms.length);
  if (!ms.length || ms.every((m) => m.atoms.every((a) => Math.abs(a.x) < 1e-6 && Math.abs(a.y) < 1e-6))) return false;
  if (ms.some((m) => m.atoms.length > 1 && m.atoms.every((a) => Math.abs(a.x - m.atoms[0].x) < 1e-6 && Math.abs(a.y - m.atoms[0].y) < 1e-6))) return false;
  const boxes = ms.map(molBox);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const p = boxes[i], q = boxes[j];
      if (p.x1 <= q.x2 && q.x1 <= p.x2 && p.y1 <= q.y2 && q.y1 <= p.y2) return false;
    }
  }
  return true;
}

/**
 * A reaction whose molecules stand where they were drawn but not in a row (products above or
 * left of the starting materials): the molecules left where they are and an arrow put from the
 * starting materials towards the products. False, with nothing changed, when they are too close
 * for one.
 */
function arrowAcross(scene: FScene, unit: number): boolean {
  const union = (role: FRole) => {
    const bs = scene.mols.filter((m) => m.role === role && m.atoms.length).map(molBox);
    return bs.length ? { x1: minOf(bs.map((b) => b.x1)), y1: minOf(bs.map((b) => b.y1)), x2: maxOf(bs.map((b) => b.x2)), y2: maxOf(bs.map((b) => b.y2)) } : null;
  };
  const r = union('reactant'), p = union('product');
  if (!r || !p) return false;
  const rc = { x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 }, pc = { x: (p.x1 + p.x2) / 2, y: (p.y1 + p.y2) / 2 };
  const len = Math.hypot(pc.x - rc.x, pc.y - rc.y);
  if (len < 1e-6) return false;
  const d = { x: (pc.x - rc.x) / len, y: (pc.y - rc.y) / len };
  const half = (b: { x1: number; y1: number; x2: number; y2: number }) => Math.abs(d.x) * (b.x2 - b.x1) / 2 + Math.abs(d.y) * (b.y2 - b.y1) / 2;
  const gap = unit * 0.6;
  const from = half(r) + gap, to = len - half(p) - gap;
  if (to - from < unit) return false;
  scene.arrows.push({ x1: rc.x + d.x * from, y1: rc.y + d.y * from, x2: rc.x + d.x * to, y2: rc.y + d.y * to, kind: 'synthesis' });
  return true;
}

const DISPLAY: Record<FStereo, BondDisplay> = { wedge: 'wedge', hash: 'hashWedge', wavy: 'wavy' };

/** Whether a bond is in a ring of eight atoms or fewer. */
function inEightRing(m: FMol, bond: FBond, byAtom: Map<number, number[]>): boolean {
  let at = [bond.a];
  const seen = new Set(at);
  for (let step = 0; step < 7 && at.length; step++) {
    at = at.flatMap((k) => (byAtom.get(k) ?? []).flatMap((j) => {
      const b = m.bonds[j], to = b.a === k ? b.b : b.a;
      if (b === bond || b.hbond || b.dative || seen.has(to)) return [];
      seen.add(to);
      return [to];
    }));
    if (at.includes(bond.b)) return true;
  }
  return false;
}

/**
 * How a bond read from a file is drawn. An "either" double bond is drawn crossed only where it could
 * be E or Z (each end bonded to something else; a label's S=O written out is not), and only with
 * `either`: for a real file someone opened or pasted, not the chemistry engine's molfile for a
 * SMILES or one kept in an SI project, which marks every double bond the SMILES leaves open so (what draws a SMILES or
 * a name asks for it: addMolfile's `either`, here 'smiles'. A ring of eight's is left plain, as COD and cyclooctene mean cis unless trans is said).
 */
function bondDisplay(m: FMol, b: FBond, either: boolean | 'smiles', byAtom: Map<number, number[]>): BondDisplay {
  if (b.dative) return 'dative';
  if (b.hbond) return 'hydrogen';
  if (b.look) return b.look;
  if (!b.stereo) return 'solid';
  if (b.order === 2) {
    // (another bond at the atom, found through the atom's bonds, not by going through every bond of the molecule for each crossed one)
    const others = (k: number) => (byAtom.get(k) ?? []).some((j) => m.bonds[j] !== b);
    if (b.stereo !== 'wavy' || !others(b.a) || !others(b.b)) return 'solid';
    return either === true || (either === 'smiles' && !inEightRing(m, b, byAtom)) ? 'wavy' : 'solid';
  }
  return DISPLAY[b.stereo];
}

/**
 * A molecule's multicentre points: for each "*" atom at one end of a multicentre bond, the atoms it
 * stands for and whether it is a variable attachment. Drawn as a multicentre point (Atom.multi), not
 * an atom, its bond a hapto bond (or the variable attachment's bond as the file has it).
 */
function multicentres(m: FMol): Map<number, { ends: number[]; variable: boolean }> {
  const out = new Map<number, { ends: number[]; variable: boolean }>();
  for (const b of m.bonds) {
    if (!b.endpts || b.endpts.length < 2) continue;
    const s = m.atoms[b.a]?.sym === '*' ? b.a : m.atoms[b.b]?.sym === '*' ? b.b : -1;
    if (s >= 0 && !out.has(s) && !b.endpts.includes(s)) out.set(s, { ends: b.endpts, variable: b.attach === 'any' });
  }
  return out;
}

/** The usual valence of an atom of an η³ chain toMolfile writes out (haptoRings), by its symbol: the writer's own table. */
const chainValence = (sym: string): number | undefined => { const z = elementNumber(sym); return z !== undefined && Object.hasOwn(ETA_LIGAND_VALENCE, z) ? ETA_LIGAND_VALENCE[z] : undefined; };

/**
 * A hapto ring written out Kekulé exactly as this program writes a Cp drawn with a circle (an odd
 * ring of carbons, all of it one hapto bond's ends, one carbon stated with valence 3 and the
 * bonds round the ring from it single, double, single… single) put back as the ring of 1½ bonds
 * with a circle, its stated valence dropped. Works on a copy: the molecule given is left as it
 * is, and the copy (with the bonds made 1½ in `circles`) is what to draw. A Cp drawn Kekulé here
 * is written the same way, so it opens with a circle too.
 */
function haptoRings(m: FMol, centres: Map<number, { ends: number[]; variable: boolean }>): { mol: FMol; circles: Set<FBond> } {
  let mol = m;
  const circles = new Set<FBond>();
  // (the bonds at a set of atoms, found through the atoms' bonds when first wanted, not by going through every bond of the molecule for each ring: a
  // complex with many rings would take time in the square of its bonds; the bonds are put back at their own places, so these stay right)
  let byAtom: Map<number, number[]> | undefined;
  const indicesAt = (ids: Iterable<number>) => bondIndicesAt(byAtom ??= bondsByAtom(m.bonds), ids);
  for (const c of centres.values()) {
    if (c.variable || c.ends.length < 3 || c.ends.length % 2 === 0) continue;
    const ends = new Set(c.ends);
    // an η³-allyl written CH2=CH–CH2 with its singly bonded end's valence, 3 (V3000 VAL=), as
    // toMolfile writes it for files: that end is drawn a plain carbon again, as it was drawn, not
    // "CH2", so the engine's molfile gives it as the allyl anion on the metal cation (C3H5⁻ Pd⁺)
    // (and an η³-propargyl written CH2–C≡CH the same way, the anion C3H3⁻)
    if (c.ends.length === 3) {
      const chain = indicesAt(ends).map((k) => mol.bonds[k]).filter((b) => ends.has(b.a) && ends.has(b.b));
      const stated = c.ends.filter((k) => mol.atoms[k].hCount !== undefined);
      // (a chain whose middle carbon has its double bond outside it: an end stated with all its
      // hydrogens, the OH of a hydrogencarbonate, opens labelled so. Drawn plain it would be the O of
      // a carbonate, which toMolfile writes with both ends as anions)
      const sums = chain.length === 2 && chain.every((b) => b.order === 1) ? bondSums(indicesAt(ends).map((k) => mol.bonds[k])) : undefined;
      const mid = c.ends.find((k) => chain.filter((b) => b.a === k || b.b === k).length === 2);
      if (sums && mid !== undefined && mol.atoms[mid].sym === 'C' && sums.get(mid) === 4) {
        for (const k of stated) {
          const a = mol.atoms[k];
          if (k === mid || a.label || a.charge || !['C', 'O', 'S', 'Se', 'Te'].includes(a.sym) || a.hCount! + (sums.get(k) ?? 0) !== chainValence(a.sym)) continue;
          if (mol === m) mol = { ...m, atoms: m.atoms.slice(), bonds: m.bonds.slice() };
          mol.atoms[k] = { ...a, showH: true };
        }
      }
      if (chain.length !== 2 || chain.some((b) => b.stereo) || !['1,2', '1,3'].includes([...chain.map((b) => b.order)].sort().join()) || stated.length !== 1) continue;
      // (an end or middle may be any atom toMolfile writes such a ligand with (ETA_LIGAND_VALENCE:
      // B, Si, Ge, N, P, As, Sb, O, S, Se, Te) as well as a carbon: a 1-azaallyl C–C–N, a
      // cyanomethyl N≡C–CH2, a carboxylate's O–C–O; the stated atom has its usual valence less one,
      // 3 for a carbon, 2 for an N, 1 for an O)
      if (c.ends.some((k) => chainValence(mol.atoms[k].sym) === undefined || mol.atoms[k].charge)) continue;
      const s0 = stated[0];
      // (only a carbon or an O, S, Se or Te end is put back plain: drawn plain, the canvas gives it
      // the hydrogens stated (CH2, O). An N, P, As or Sb end the writer states (the NH of an
      // η³-amidinate) would open as NH2 drawn plain on a single bond, so it keeps its stated
      // hydrogen, and opens labelled NH as statedLabel gives it)
      if (!['C', 'O', 'S', 'Se', 'Te'].includes(mol.atoms[s0].sym)) continue;
      const own = chain.filter((b) => b.a === s0 || b.b === s0);
      if (own.length !== 1 || own[0].order !== 1 || mol.atoms[s0].hCount! + Math.ceil(bondSum(indicesAt([s0]).map((k) => mol.bonds[k]), s0) - 1e-6) !== chainValence(mol.atoms[s0].sym)! - 1) continue;
      if (mol === m) mol = { ...m, atoms: m.atoms.slice(), bonds: m.bonds.slice() };
      const { hCount: _h, ...atom } = mol.atoms[s0];
      mol.atoms[s0] = atom;
      continue;
    }
    // (the bonds as the file has them: a bond shared with a fused η⁵ ring put back before, as the
    // two rings of η⁵,η⁵-pentalenyl share one, is 1½ in the copy by now)
    const ringAt = indicesAt(ends).filter((k) => ends.has(m.bonds[k].a) && ends.has(m.bonds[k].b));
    const ring = ringAt.map((k) => m.bonds[k]);
    const at = (k: number) => ring.filter((b) => b.a === k || b.b === k);
    // (a ring's N or P with the hydrogen stated for it, or with nothing stated, on its two ring bonds: a pyrrole's NH,
    // labelled so. Drawn plain it is a pyrrolyl's, which this program writes with its valence of 2)
    if (ring.length === ends.size) for (const k of c.ends) {
      const a = mol.atoms[k];
      if (!['N', 'P', 'As'].includes(a.sym) || a.label || a.charge || a.rad || (a.hCount ?? 1) !== 1 || bondSum(indicesAt([k]).map((i) => mol.bonds[i]), k) !== 2) continue;
      if (mol === m) mol = { ...m, atoms: m.atoms.slice(), bonds: m.bonds.slice() };
      mol.atoms[k] = { ...a, hCount: 1, showH: true };
    }
    const stated = c.ends.filter((k) => mol.atoms[k].hCount !== undefined);
    if (ring.length !== ends.size || c.ends.some((k) => at(k).length !== 2 || mol.atoms[k].sym !== 'C' || mol.atoms[k].charge)) continue;
    if (ring.some((b) => (b.order !== 1 && b.order !== 2) || b.stereo) || stated.length !== 1) continue;
    // valence 3 on that carbon (V3000 VAL=3: its stated hydrogens and its bonds), as written
    const s0 = stated[0];
    if (mol.atoms[s0].hCount! + Math.ceil(bondSum(indicesAt([s0]).map((k) => mol.bonds[k]), s0) - 1e-6) !== 3) continue;
    // round the ring from it: single, double, single… and single back to it
    const order: number[] = [];
    let cur = s0, prev: FBond | null = null;
    for (let k = 0; k < ring.length; k++) {
      const next = at(cur).find((b) => b !== prev);
      if (!next) break;
      order.push(next.order);
      prev = next;
      cur = next.a === cur ? next.b : next.a;
    }
    if (cur !== s0 || order.length !== ring.length || order.some((o, k) => o !== (k % 2 === 1 && k < ring.length - 1 ? 2 : 1))) continue;
    // (the copy made on the first ring put back; the bonds and atom changed are new objects)
    if (mol === m) mol = { ...m, atoms: m.atoms.slice(), bonds: m.bonds.slice() };
    for (const i of ringAt) {
      if (circles.has(mol.bonds[i])) continue;
      const nb = { ...mol.bonds[i], order: 1.5 };
      mol.bonds[i] = nb;
      circles.add(nb);
    }
    const { hCount: _h, ...atom } = mol.atoms[s0];
    mol.atoms[s0] = atom;
  }
  return { mol, circles };
}

/** A multicentre point's atom made into one, after all the molecule's atoms are drawn (`ids` the drawing's for the file's). */
function drawMulticentres(doc: Doc, centres: Map<number, { ends: number[]; variable: boolean }>, ids: number[]): void {
  for (const [s, c] of centres) {
    const multi = c.ends.map((k) => ids[k]).filter((id) => id !== undefined);
    if (multi.length >= 2) doc.updateAtom(ids[s], { multi, ...(c.variable ? { variable: true } : {}) });
  }
}

/** A bond read from a file: a hapto bond (to a multicentre point) is a plain single bond, as drawn here. */
function bondOrderOf(b: FBond, centres: Map<number, unknown>): number {
  return b.endpts && b.attach === 'all' && (centres.has(b.a) || centres.has(b.b)) ? 1 : b.order;
}

/**
 * Was this molfile written by the chemistry engine (RDKit names itself on the header's program
 * line, BIOVIA CTfile Formats 2020, header block line 2)? Its "either" double bonds are every one
 * a SMILES left open, not ones someone drew crossed.
 */
export function engineMolfile(mol: string): boolean {
  return ENGINE_LINE(mol.replace(/\r\n?/g, '\n').split('\n')[1]);
}

/**
 * A molfile kept in a project (an SI compound's structure.mol) as a drawing in `style`. Such files
 * come from three places: the engine (Structure from Name or SMILES), drawn here (whose writer
 * marks only a double bond drawn crossed as "either"), or the person's own files and imports
 * (another program's, as real as a file opened). Only the engine's are read with their "either"
 * marks drawn plain; the rest are drawn crossed as a real file is.
 */
export function keptMolfileDoc(mol: string, style: DocStyle): Doc | null {
  const scene = readScene('mol', mol);
  return scene ? sceneToDoc(scene, style, null, { fromFile: !engineMolfile(mol) }).doc : null;
}

/** Kept molfiles already written for the engine (engineMolfileOf), by their text. */
const engineOfKept = new Map<string, string>();
const ENGINE_OF_KEPT_MOST = 2000;

/**
 * The chemistry engine's molfile for a kept molfile (an SI compound's structure.mol): what every
 * formula, weight, SMILES and check of it is worked out from. A kept molfile is the one written for
 * files (molfileToKeep), which the engine misreads: a hapto ring is a "*" atom with a coordination
 * bond, a metal carbonyl is not charge-split, a label is a superatom group, and it may be V3000. So
 * it is read as its drawing, as it is shown, and written as the engine needs it (toMolfile), as a
 * structure drawn here always was. Any other (keptHere: the engine's, another program's, one written
 * for the engine here before), text that is not a molfile (a SMILES) and one that can't be read
 * whole are given back as they are.
 */
export function engineMolfileOf(mol: string, style: DocStyle): string {
  if (!mol.trim() || !keptHere(mol)) return mol;
  const known = engineOfKept.get(mol);
  if (known !== undefined) return known;
  let out = mol;
  try {
    // (one that can't be read whole, a bond to an atom that isn't there say, goes to the engine as
    // it is, which says it can't be read, rather than as the smaller structure that could be)
    const whole = readMolfile(mol, { keepSup: true });
    // (a numbered repeat group, kept as a multiple group, with every unit the file has: drawn out again from the
    // one unit shown it could come out otherwise, with an ion across a bracket, or over the most atoms drawn out)
    const all = whole && whole.bonds.length === declaredBonds(mol) ? readMolfile(mol, { allUnits: true }) : null;
    const d = all ? sceneToDoc({ mols: [all], arrows: [], pluses: [], texts: [], unit: 1.5 }, style, null, { fromFile: !engineMolfile(mol) }).doc : null;
    // (with the drawn and/or stereo groups and the Rac or Rel flag, as every engine molfile for
    // SMILES has them: a racemate is not one enantiomer to SI SMILES or the library's duplicates)
    // (one kept as its one unit with its count, drawn out if it can be: the engine weighs the whole molecule)
    const groups = d?.atoms.size ? visibleRepeatGroups(d) : [];
    const x = groups.length ? expandNumbered(d!, d!.atoms.keys(), groups) : null;
    const m = x ? toMolfile(x.doc, x.ids, '', { enhanced: true, flagOwners: flagOwners(d!) }) : d?.atoms.size ? toMolfile(d, d.atoms.keys(), '', { enhanced: true }) : null;
    if (m?.molblock && !m.unknownLabels.length) out = m.molblock;
  } catch { out = mol; }
  if (engineOfKept.size >= ENGINE_OF_KEPT_MOST) engineOfKept.delete(engineOfKept.keys().next().value!);
  engineOfKept.set(mol, out);
  return out;
}

/** Kept molfiles already looked at by keptNumberedLeft, by their text. */
const leftOfKept = new Map<string, boolean>();

/**
 * Does a kept molfile (an SI compound's structure.mol) hold a numbered repeat group too large to
 * draw out (or with no one way to repeat), kept as one unit with its brackets (a structural repeat
 * unit labelled with its count)? Its engine molfile (engineMolfileOf) is then one unit of it, so no
 * formula or weight is given for it rather than a wrong one, as the Compound Library does.
 */
export function keptNumberedLeft(mol: string, style: DocStyle): boolean {
  if (!mol.trim() || !keptHere(mol) || !/\bSRU\b/.test(mol)) return false;
  const known = leftOfKept.get(mol);
  if (known !== undefined) return known;
  let left = false;
  try { const d = keptMolfileDoc(mol, style); left = !!d && numberedLeft(d, [...d.atoms.keys()]); } catch { left = false; }
  if (leftOfKept.size >= ENGINE_OF_KEPT_MOST) leftOfKept.delete(leftOfKept.keys().next().value!);
  leftOfKept.set(mol, left);
  return left;
}

/** Is a kept molfile, another program's too, a polymer (brackets labeled n, or a range)? Its engine molfile is one unit with its ends: another compound, to name or to look up. */
export function keptPolymer(mol: string, style: DocStyle): boolean {
  if (!/\bSRU\b/.test(mol)) return false;
  try { const d = keptMolfileDoc(mol, style); return !!d && isPolymer(d.atoms.keys(), repeatGroups(d)); } catch { return false; }
}

/** Said where the formula would show for a structure with a numbered repeat group too large to draw out. */
export const NUMBERED_LEFT_NOTE = 'It has a numbered repeat group that can\'t be drawn out (too large to draw out, or with no one way to repeat it), so no formula or mass is given for it (one unit\'s would be wrong).';

/**
 * Is this a molfile kept as written for files here (molfileToKeep), the only kind engineMolfileOf
 * works out again? Not the engine's own (Structure from Name), not another program's (a library
 * record imported from an SD file, whose 3-D coordinates or isotopes the drawing would not keep),
 * and not one written for the engine here before structures were kept for files: V2000 with a
 * dative bond, type 9, or a hydrogen bond, type 10, which only the engine's molfile writes in
 * V2000 (for files they make it V3000). Text that is not a molfile (a SMILES) is not either.
 */
function keptHere(mol: string): boolean {
  const lines = mol.replace(/\r\n?/g, '\n').split('\n');
  // (M  END after the header and counts lines: a title may start with it)
  if (!OUR_HEADER.test(lines[1] ?? '') || !lines.some((l, i) => i >= 4 && l.startsWith('M  END'))) return false;
  const counts = lines[3] ?? '';
  if (/V3000/.test(counts)) return true;
  const na = parseInt(counts.slice(0, 3), 10), nb = parseInt(counts.slice(3, 6), 10);
  if (!(na >= 0) || !(nb >= 0)) return false;
  return !lines.slice(4 + na, 4 + na + nb).some((l) => { const t = parseInt(l.slice(6, 9), 10); return t === 9 || t === 10; });
}

/** The bonds a molfile's counts line (V2000) or COUNTS line (V3000) says it has. */
function declaredBonds(mol: string): number {
  const lines = mol.replace(/\r\n?/g, '\n').split('\n');
  const countsLine = lines.map(v30Line).find((t) => t !== null && t.startsWith('COUNTS ')) ?? '';
  const v30 = /^COUNTS +\d+ +(\d+)/.exec(countsLine);
  return v30 ? Number(v30[1]) : parseInt((lines[3] ?? '').slice(3, 6), 10);
}

/**
 * The molfile an SI compound's structure or a Compound Library entry keeps: the one written for
 * files, as Save As MOL writes it (labels as superatom groups, hapto and dative bonds, enhanced
 * stereo and the chiral flag; V3000 only when V2000 can't hold the drawing), but without atom-map
 * numbers, which belong to a reaction drawing and not to a compound. The engine works from
 * engineMolfileOf of it.
 */
export function molfileToKeep(doc: Doc, ids: number[], species: MolfileOptions['species'] = [], flagOwners?: MolfileOptions['flagOwners'], mols?: MolNoteSource[], repeats?: RepeatToWrite[]): string {
  const v3000 = ids.length > 999 || doc.bonds.size > 999;
  const ex = toMolfile(doc, ids, '', { species, v3000, files: true, ...(flagOwners ? { flagOwners } : {}), ...(repeats?.length ? { repeats } : {}) });
  // (this molfile is kept inside Chemweave, not written for another program: nothing is said about
  // the bond types another program may not open, which is about a file that leaves the app)
  mols?.push({ ...ex, dativeKept: undefined, haptoKept: undefined });
  return ex.molblock;
}

/** The atoms `ids` with each numbered repeat group drawn out, as the kept molfile writes them (drawingMolfileToKeep). */
function drawnOut(doc: Doc, ids: number[], ions?: readonly PlacedSpecies[]): { md: Doc; mids: number[]; owners: MolfileOptions['flagOwners']; reps: RepeatToWrite[] | undefined; x: RepeatExpansion | null } {
  // (without the brackets that repeat nothing: an ion's charge, a radical's dot, a transition state's dagger)
  const groups = withoutIons(visibleRepeatGroups(doc));
  const x = groups.length ? expandNumbered(doc, ids, groups, undefined, ions) : null;
  return { md: x?.doc ?? doc, mids: x?.ids ?? ids, owners: x ? flagOwners(doc) : undefined, reps: groups.length ? repeatsToWrite(doc, ids, x) : undefined, x };
}

/**
 * A whole drawing as the molfile kept for files (an SI compound's structure.mol): its structures
 * and the counterions typed as text beside them, so a counterion (BF4−) is kept with the cation and
 * counted in the formula and analysis worked out from it: the text boxes every whole-drawing path
 * counts (drawingSpecies), so the ions typed beside a charged structure, and what is grouped
 * with a structure or set to Chemical by hand; other text that reads as chemistry (a compound
 * number "IV", the compound's own name "EtOH", a solvent "CDCl3", a note such as "Na+" beside a
 * neutral compound) is a note, not part of the compound.
 */
export function drawingMolfileToKeep(doc: Doc, notes?: string[]): string {
  const ids = [...doc.atoms.keys()];
  const plainMols: MolNoteSource[] = [];
  if (!ids.length) return molfileToKeep(doc, ids, [], undefined, notes ? plainMols : undefined);
  // (each numbered repeat group drawn out, as the Analysis panel weighs it, and written as a multiple
  // group: the file holds the whole molecule, CH3-[CH2]4-CH3 as hexane, never the propane its drawn
  // atoms alone are, for every program that reads it, and reads back here as drawn, its brackets
  // and the unit shown, for the picture and Edit Structure; the chiral flags from the drawing, which
  // the drawn-out copy has no shapes for)
  const typed = drawingSpecies(doc);
  const { md, mids, owners, reps, x } = drawnOut(doc, ids, typed);
  const plain = molfileToKeep(md, mids, [], owners, notes ? plainMols : undefined, reps);
  const ions = speciesDrawnOut(typed, x);
  if (ions.length) {
    const ionMols: MolNoteSource[] = [];
    const out = molfileToKeep(md, mids, ions, owners, notes ? ionMols : undefined, reps);
    if (notes) {
      const left = ions.some(isIon) ? molCharge(out) : 0;
      pushAll(notes, molNoteSentences(ionMols, { v3000: false }));
      if (left) pushAll(notes, molNoteSentences([{ chargeLeft: left }]));
    }
    return out;
  }
  if (notes) pushAll(notes, molNoteSentences(plainMols, { v3000: false }));
  return plain;
}

/**
 * The text boxes read as chemistry that count with a whole drawing taken as one, the one rule of
 * every whole-drawing path (Save As MOL, Export Molfile with nothing selected, Batch Convert, a
 * picture's alt text in PowerPoint and Word, an SI compound's structure, a spreadsheet cell's or a
 * document figure's structure and its copies; the maintainer's choice): a text box set to Chemical
 * by hand always counts; a typed ion grouped with a structure (Format ▸ Group) counts, as
 * groupedIons counts it; and so does every typed ion where a drawn structure has a charge, each once,
 * whether or not they balance (Mg²⁺ drawn, one Cl⁻ typed: Cl⁻ once). Any other text that reads as chemistry (a compound number "IV", the
 * compound's own name "EtOH", grouped with it or not, a solvent "CDCl3" or a reagent "DMAP" beside
 * it, a note "Na+" beside a neutral compound) is a note, not part of the compound, unless set to
 * Chemical. A drawing with no structure is its typed species, every one.
 * A selection keeps counting what was selected (chemistryInSelection in main.ts).
 * `atomIds`: the structures counted, when not every atom (Export Molfile leaves out a hidden figure's).
 */
export function drawingSpecies(doc: Doc, m: Measure = plainMeasure(doc), atomIds?: readonly number[]): PlacedSpecies[] {
  if (!doc.captions.size) return [];
  const ids = atomIds ? atomIds.filter((id) => doc.atoms.has(id)) : [...doc.atoms.keys()];
  if (!ids.length) return allSpecies(doc, m);
  const groups = new Set<number>();
  for (const id of ids) { const g = doc.atoms.get(id)!.grp; if (g !== undefined) groups.add(g); }
  const kept = new Set<Caption>(), rest: Caption[] = [];
  for (const c of doc.captions.values()) {
    if (!captionSpecies(doc, c, m)) continue;
    // (grouped: a typed ion, as groupedIons counts it; neutral text grouped with a structure, its
    // name "EtOH" or a compound number "IV", is a label, not a second compound)
    if (c.chem === true || (c.grp !== undefined && groups.has(c.grp) && captionSpecies(doc, c, m)!.charge)) kept.add(c);
    else rest.push(c);
  }
  // (the ions as they are drawn, each once and none left out: extra ones, or too few, are said
  // (chargeLeftNote, unbalancedIons) and not put right)
  if (rest.length && chargedParts(doc, ids).length) for (const c of rest) if (captionSpecies(doc, c, m)!.charge) kept.add(c);
  // (in the drawing's own order of text boxes, as every text box was taken before)
  return placeSpecies(doc, [...doc.captions.values()].filter((c) => kept.has(c)), m);
}

/** Whether a typed species is an ion (nitromethane's + and − are its own: it has no charge). */
const isIon = (sp: PlacedSpecies): boolean => netCharge(sp.graph) !== 0;

/** A molfile's net charge. */
const molCharge = (mb: string): number => (readMolfile(mb, { keepSup: true })?.atoms ?? []).reduce((q, a) => q + (a.charge || 0), 0);

/** Every place in a scene (far-places.ts). */
const scenePlaces = (s: Pick<FScene, 'mols'> & Partial<FScene>): PlaceIn[] => [
  ...s.mols.flatMap((m): PlaceIn[] => [...m.atoms.map((a): PlaceIn => [a, 'x', 'y']), ...(m.repeats ?? []).flatMap((r) => r.brackets.flatMap((b): PlaceIn[] => [[b, 0, 1], [b, 2, 3]]))]),
  ...(s.arrows ?? []).flatMap((a): PlaceIn[] => [[a, 'x1', 'y1'], [a, 'x2', 'y2']]),
  ...[...(s.pluses ?? []), ...(s.texts ?? [])].map((p): PlaceIn => [p, 'x', 'y']),
];

/** What sceneToDoc says about the file it drew. */
export interface SceneStats { atoms: number; bonds: number; arrows: number; texts: number }

/**
 * Draw a scene as a new drawing in `style`, scaled so its bonds are the style's length and put at
 * the page's top left (or round the origin when there's no page). `fromFile`: the scene is a real file's (opened, pasted, an SD record), whose "either" double bonds are drawn crossed.
 */
export function sceneToDoc(scene: FScene, style: DocStyle, page: Doc['page'] = null, opts: { fromFile?: boolean; /** As addMolfile's. */ either?: boolean } = {}): { doc: Doc; stats: SceneStats } {
  const doc = new Doc();
  doc.style = { ...style };
  doc.page = page;
  const at = scenePlaces(scene);
  soundNumbers(at);
  const lengths = scene.mols.flatMap((m) => m.bonds.map((b) => Math.hypot(m.atoms[b.a].x - m.atoms[b.b].x, m.atoms[b.a].y - m.atoms[b.b].y))).filter((l) => l > 1e-6);
  const unit = median(soundLengths(lengths)) || scene.unit || 1;
  // (half as far as may be: moved to the page below, none is past it)
  const most = (MAX_PLACE * unit) / style.bondLength / 2;
  let middle = bringNear(at, most);
  if (middle.far) scene.farPlaces = middle.far;
  if (!scene.arrows.length && scene.mols.some((m) => m.role)
    && !(scene.keepPlaces && usablePlaces(scene) && (arrowBetween(scene, unit) || arrowAcross(scene, unit)))) {
    // (a file whose y goes down, Chem4Word's: laid out the other way up, or its agents would stand below the arrow)
    const turn = () => {
      for (const m of scene.mols) {
        for (const a of m.atoms) a.y = -a.y;
        for (const r of [...m.repeats ?? [], ...m.groups ?? []]) r.brackets = r.brackets.map(([x1, y1, x2, y2]) => [x1, -y1, x2, -y2]);
      }
    };
    if (scene.yDown) turn();
    layOutReaction(scene, unit);
    if (scene.yDown) turn();
    // (its molecules set out in a row: the middle is that of where they are now)
    if (middle.far) middle = { ...bringNear(scenePlaces(scene), most), far: middle.far };
  }
  const k = style.bondLength / unit, sy = scene.yDown ? k : -k;
  const P = (x: number, y: number) => ({ x: x * k, y: y * sy });
  const stats: SceneStats = { atoms: 0, bonds: 0, arrows: 0, texts: 0 };
  const firstAtom: number[] = [];
  const lw = style.lineWidth;
  // (the AND and OR numbers the molfiles before have used, kept as they are added, not read again from the drawing for each)
  const usedGroups = scene.groupsPerMol ? usedStereoGroups([]) : null;
  doc.bulk(() => {
    for (const mol of scene.mols) {
      const read = mol.sup?.length ? contract({ ...mol, atoms: mol.atoms.map((a) => ({ ...a })) }, mol.sup) : mol;
      const ids: number[] = [];
      const centres = multicentres(read);
      const { mol: m, circles } = haptoRings(read, centres);
      const sums = bondSums(m.bonds);
      // (in a file of molfiles, an and or or group number a molfile before this one used goes to a free number, as in
      // addMolfile: each molfile numbers its groups from 1, so two records' &1 are two mixtures, not one; CTfile Formats,
      // BIOVIA 2020, V3000 collections. Only for a molecule with such a group: the others hand out no number)
      const groups = usedGroups && m.atoms.some((a) => a.enh && a.enh.type !== 'abs')
        ? enhancedGroupsFrom(usedGroups, m.atoms.map((a) => a.enh)) : (_t: 'and' | 'or', g: number) => g;
      for (const [i, a] of m.atoms.entries()) {
        const p = P(a.x, a.y);
        if (centres.has(i)) { ids.push(doc.addAtom(p.x, p.y, 0, { multi: [] }).id); continue; }
        const z = a.label ? undefined : elementNumber(a.sym);
        const radical = RADICAL_OF(a.rad);
        // (a label with its own mass or radical, an ¹⁸O OMe: the atom is the label's first element,
        // as it was drawn, so the next save writes them on that atom again; review of PR #1074)
        const headZ = z === undefined ? labelHeadZ(a) : undefined;
        // (an element with the hydrogens the file states, where the valence rule gives another number: OH, CH)
        const label = z === undefined ? (a.sym === 'R#' ? 'R' : a.sym) : statedLabel(m, i, z, sums);
        const atom = doc.addAtom(p.x, p.y, z ?? headZ ?? 6, {
          charge: a.charge ?? 0, label, ...(a.iso ? { isotope: a.iso } : {}), ...(radical ? { radical } : {}),
          ...(a.map ? { mapNo: a.map, atomNumber: String(a.map), showNumber: true } : {}),
          ...(a.enh ? { enhStereo: a.enh.type === 'abs' ? { ...a.enh } : { ...a.enh, group: groups(a.enh.type, a.enh.group ?? 1) } } : {}),
        });
        ids.push(atom.id);
      }
      const byAtom = bondsByAtom(m.bonds);
      for (const b of m.bonds) {
        if (ids[b.a] === undefined || ids[b.b] === undefined || b.a === b.b) continue;
        doc.addBond(ids[b.a], ids[b.b], bondOrderOf(b, centres), centres.has(b.a) || centres.has(b.b) ? 'solid' : bondDisplay(m, b, opts.fromFile || (opts.either ? 'smiles' : false), byAtom), { ...(circles.has(b) ? { circle: true } : {}), ...(b.faceGuessed ? { faceGuessed: true } : {}), ...(b.atA ? { beginAttach: b.atA } : {}), ...(b.atB ? { endAttach: b.atB } : {}) });
        stats.bonds++;
      }
      drawMulticentres(doc, centres, ids);
      plainOnLines(doc, m, ids);
      ownChargesShown(doc, m, ids);
      for (const id of ids) if (id !== undefined) endsOfCharacter(doc, id);
      addRepeatBrackets(doc, m, P);
      // a chiral flag of 1 (the wedges show the absolute configuration) comes in as an Abs flag on
      // each structure it applies to (review F1-R02, F1c-R03); a flag of 0 becomes a Rac flag only
      // for a real file's text, never for the engine's molfile of a SMILES (review #488)
      addAbsFlags(doc, m, ids, !!opts.fromFile);
      stats.atoms += ids.length;
      firstAtom.push(ids.length ? minOf(ids) : -1);
    }
    const arrowIds: number[] = [];
    for (const r of scene.arrows) {
      const t = P(r.x1, r.y1), h = P(r.x2, r.y2);
      if (Math.hypot(h.x - t.x, h.y - t.y) < 1e-3) continue;
      const a: Omit<Arrow, 'id'> = { tail: t, head: h, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: lw * 10, headWidth: lw * 2.5 };
      if (r.kind === 'retro') Object.assign(a, { headType: 'angle', shaftSpacing: lw * 6, headLength: lw * 6, headWidth: lw * 1.5 });
      else if (r.kind === 'equilibrium') { a.equilibrium = true; a.headStyle = 'halfLeft'; a.tailStyle = 'halfLeft'; }
      else if (r.kind === 'resonance') a.tailStyle = 'full';
      arrowIds.push(doc.addArrow(a).id);
      stats.arrows++;
    }
    const size = style.captionSize || 10;
    const caption = (cx: number, cy: number, text: string) => {
      const lines = text.split('\n');
      const w = maxOf(lines.map((l) => arialWidth(l, size)));
      const top = cy - (lines.length * size * 1.15) / 2;
      return doc.addCaption({ x: cx - w / 2, y: top + size * 0.85, runs: [{ text }], justify: 'left' });
    };
    const plusIds: number[] = [];
    for (const p of scene.pluses) { const q = P(p.x, p.y); plusIds.push(caption(q.x, q.y, '+').id); }
    const textAt: { id: number; x: number; y: number }[] = [];
    for (const t of scene.texts) { const q = P(t.x, t.y); textAt.push({ id: caption(q.x, q.y, t.text).id, ...q }); stats.texts++; }
    // one reaction arrow and molecules whose roles the file says: the step is stored with the arrow
    if (arrowIds.length === 1 && scene.mols.some((m) => m.role)) {
      const refs = (role: FRole) => scene.mols.map((m, i) => (m.role === role && firstAtom[i] >= 0 ? 'a' + firstAtom[i] : '')).filter(Boolean);
      const step: StepRoles = { reactants: refs('reactant'), products: refs('product'), above: refs('agent'), below: [], ...(plusIds.length ? { plusses: plusIds.map((id) => 'c' + id) } : {}) };
      // text over or under a left-to-right arrow (the conditions) belongs to the step too
      const r = doc.arrows.get(arrowIds[0])!;
      if (Math.abs(r.head.y - r.tail.y) < Math.abs(r.head.x - r.tail.x) / 4) {
        const ay = (r.head.y + r.tail.y) / 2, lo = Math.min(r.tail.x, r.head.x), hi = Math.max(r.tail.x, r.head.x);
        for (const t of textAt) {
          if (t.x < lo || t.x > hi || Math.abs(t.y - ay) > style.bondLength * 4) continue;
          (t.y < ay ? step.above : step.below).push('c' + t.id);
        }
      }
      if (step.reactants.length && step.products.length) doc.updateArrow(arrowIds[0], { step });
    }
    // to the page's top left, a little in (with something far off, the middle of the rest to the page's)
    const b = doc.bounds();
    if (middle.far) {
      const c = P(middle.x, middle.y);
      shiftDrawing(doc, (page ? page.w / 2 : 0) - c.x, (page ? page.h / 2 : 0) - c.y);
    } else if (b) {
      const margin = page ? Math.min(36, page.w / 10) : 0;
      shiftDrawing(doc, (page ? margin : -(b.x1 + b.x2) / 2) - (page ? b.x1 : 0), (page ? margin : -(b.y1 + b.y2) / 2) - (page ? b.y1 : 0));
    }
  });
  if (page) keepOnPage(doc);
  return { doc, stats };
}

/**
 * Add the atoms and bonds of a molfile (V2000 or V3000) to a drawing, centred at (cx, cy) and
 * scaled to its bond length; returns the new atoms' ids in the molfile's order (an abbreviation's
 * atoms, a superatom S-group, become its one labelled atom). Pasted molfiles, the chemistry
 * engine's and Spreadsheet's SD records come in here, through the same reader as File > Open:
 * aliases, R-group numbers, superatoms, the old charge column, dative and hydrogen bonds and
 * enhanced stereo all read as they do there. Throws when the molfile can't be read. `fromFile`:
 * the molblock is a file's text someone pasted, not one the chemistry engine made from a SMILES or
 * a name (whose chiral flag of 0 says nothing: review F8a-R04), so Preferences ▸ Wedges without a
 * flag applies to it.
 */
export function addMolfile(doc: Doc, molblock: string, cx: number, cy: number, opts: {
  fromFile?: boolean;
  /** Draw an "either" double bond crossed, as a file's is: the engine's molfile for a SMILES that leaves E or Z open. */ either?: boolean;
  /** Keep AND and OR group numbers the drawing already has (the person chose to: askStereoGroups). */ keepGroups?: boolean;
  /** The drawing's AND and OR numbers, read once by a caller adding many molfiles (usedStereoGroups) and kept up to date here. */ usedGroups?: UsedStereoGroups;
  /** Counts the molfile's atom lists and query bonds into this, for the caller's note (queryNotes), from this one reading. */ query?: QueryCounts;
  /** One numbering shared by several species pasted together (a reaction CXSMILES group spanning species). */ groups?: (type: 'and' | 'or', group: number) => number;
  /**
   * Given, the repeat brackets drawn round the structure (a molfile's multiple and repeat-unit
   * groups) are added to it by id: a caller that moves the atoms moves these with them, as a
   * repeat group is the atoms its brackets enclose (Paste Reaction; outside review of #1285).
   */
  shapes?: number[];
} = {}): number[] {
  const read = readMolfile(molblock);
  if (!read) throw new Error('This molfile could not be read.');
  if (opts.query) countQueries(read, opts.query);
  soundNumbers(scenePlaces({ mols: [read] }));
  const centres = multicentres(read);
  const { mol: m, circles } = haptoRings(read, centres);
  // average bond length, to scale to the drawing's bond length
  const lengths = m.bonds.map((b) => Math.hypot(m.atoms[b.a].x - m.atoms[b.b].x, m.atoms[b.a].y - m.atoms[b.b].y)).filter((l) => l > 1e-6);
  // (a bond to an atom extremely far off says nothing of the others)
  const usual = 1000 * median(soundLengths(lengths)), used = lengths.filter((l) => l <= usual);
  const k = used.length ? doc.style.bondLength / (used.reduce((t, l) => t + l, 0) / used.length) : doc.style.bondLength;
  const middle = bringNear(scenePlaces({ mols: [m] }), MAX_PLACE / k / 2);
  if (middle.far && opts.query) opts.query.farPlaces = (opts.query.farPlaces ?? 0) + middle.far;
  const n = Math.max(1, m.atoms.length);
  const mx = middle.far ? middle.x : m.atoms.reduce((t, a) => t + a.x, 0) / n, my = middle.far ? middle.y : m.atoms.reduce((t, a) => t + a.y, 0) / n;
  const ids: number[] = [];
  // an and or or group numbered as one the drawing has already goes to a free number: each
  // pasted species (a reaction's, numbered from 1 each) is a group of its own, not joined to one there
  // (only a molfile with such a group looks at the drawing's numbers; one adding many is given them, read once)
  const grouped = !opts.keepGroups && m.atoms.some((a) => a.enh && a.enh.type !== 'abs');
  const groups = opts.groups ?? (!grouped ? (_t: 'and' | 'or', g: number) => g
    : opts.usedGroups ? enhancedGroupsFrom(opts.usedGroups, m.atoms.map((a) => a.enh)) : enhancedGroupsFor(doc, m.atoms.map((a) => a.enh)));
  const sums = bondSums(m.bonds);
  for (const [i, a] of m.atoms.entries()) {
    if (centres.has(i)) { ids.push(doc.addAtom(cx + (a.x - mx) * k, cy - (a.y - my) * k, 0, { multi: [] }).id); continue; }
    const z = a.label ? undefined : elementNumber(a.sym);
    const radical = RADICAL_OF(a.rad);
    // (pasted or inserted: a label with its own mass or radical on its first element, as when opened)
    const atom = doc.addAtom(cx + (a.x - mx) * k, cy - (a.y - my) * k, z ?? labelHeadZ(a) ?? 6, {
      charge: a.charge ?? 0, label: z === undefined ? (a.sym === 'R#' ? 'R' : a.sym) : statedLabel(m, i, z, sums), ...(a.iso ? { isotope: a.iso } : {}), ...(radical ? { radical } : {}),
      // a mapped reaction's atom-atom numbers are shown beside the atoms
      ...(a.map ? { mapNo: a.map, atomNumber: String(a.map), showNumber: true } : {}),
      ...(a.enh ? { enhStereo: a.enh.type === 'abs' ? { ...a.enh } : { ...a.enh, group: groups(a.enh.type, a.enh.group ?? 1) } } : {}),
    });
    ids.push(atom.id);
  }
  const byAtom = bondsByAtom(m.bonds);
  for (const b of m.bonds) {
    if (ids[b.a] === undefined || ids[b.b] === undefined || b.a === b.b) continue;
    doc.addBond(ids[b.a], ids[b.b], bondOrderOf(b, centres), centres.has(b.a) || centres.has(b.b) ? 'solid' : bondDisplay(m, b, opts.fromFile || (opts.either ? 'smiles' : false), byAtom), { ...(circles.has(b) ? { circle: true } : {}), ...(b.faceGuessed ? { faceGuessed: true } : {}), ...(b.atA ? { beginAttach: b.atA } : {}), ...(b.atB ? { endAttach: b.atB } : {}) });
  }
  drawMulticentres(doc, centres, ids);
  plainOnLines(doc, m, ids);
  ownChargesShown(doc, m, ids);
  for (const id of ids) if (id !== undefined) endsOfCharacter(doc, id);
  const brackets = addRepeatBrackets(doc, m, (x, y) => ({ x: cx + (x - mx) * k, y: cy - (y - my) * k }));
  opts.shapes?.push(...brackets);
  // a chiral flag of 1 comes in as an Abs flag beside each structure it applies to, so saving it again keeps it
  addAbsFlags(doc, m, ids, !!opts.fromFile, !!opts.keepGroups);
  return ids;
}

/** A molecule's numbered repeat groups (FMol.repeats) drawn as their brackets, the labelled one last, `at` placing a file's point. */
function addRepeatBrackets(doc: Doc, m: FMol, at: (x: number, y: number) => { x: number; y: number }): number[] {
  const ids: number[] = [];
  if (!m.repeats?.length) return ids;
  let pair = newBracketPair(doc);
  for (const r of m.repeats) {
    const half = r.brackets.length === 2 ? { bracketPair: pair++ } : {};
    r.brackets.forEach(([x1, y1, x2, y2], k) => {
      const p = at(x1, y1), q = at(x2, y2);
      const last = k === r.brackets.length - 1;
      ids.push(doc.addShape({ kind: 'bracket', bracket: r.round ? 'round' : 'square', x1: p.x, y1: p.y, x2: q.x, y2: q.y, ...half, ...(r.brackets.length === 1 ? { pair: true } : {}), ...(last ? { repeat: r.label } : {}) }).id);
    });
  }
  return ids;
}

/**
 * A molfile's chiral flag of 1 drawn as an Abs flag on each of its structures (connected parts)
 * with a wedged centre not in a stereo group: the flag is the whole file's, so it says each of
 * them shows its absolute configuration (BIOVIA CTfile Formats 2020; review F1c-R03). A flag of 0
 * is drawn as a Rac flag only while Settings ▸ Preferences reads wedges alone as one enantiomer
 * (chiralPrefs), and only for a file's text (`fromFile`). `ids` are the drawing's atoms for the file's.
 * `keepGroups`: the person chose to keep the pasted and and or groups, so none is taken for one the writer made.
 */
function addAbsFlags(doc: Doc, m: FMol, ids: number[], fromFile = true, keepGroups = false): void {
  // (nothing to flag: no structure is looked at, so a long chain with no chiral flag costs nothing here)
  if (!m.absAsFlags && !absFlag(m) && !(fromFile && !m.chiral && chiralPrefs.unflagged === 'absolute')) return;
  const part = m.atoms.map((_, i) => i);
  // (the structure an atom is in: a loop, not a recursive call, with the path it walked pointed straight at the
  // top, so a chain of tens of thousands of atoms can't run out of stack)
  const top = (i: number): number => {
    let r = i;
    while (part[r] !== r) r = part[r];
    while (part[i] !== r) { const next = part[i]; part[i] = r; i = next; }
    return r;
  };
  for (const b of m.bonds) part[top(b.a)] = top(b.b);
  // (each structure's drawn atoms, and the structures each and group has atoms in, found in one pass over the atoms: a
  // file with thousands of structures would otherwise go through every atom for each)
  const members = new Map<number, number[]>();
  const andIn = new Map<number, Set<number>>();
  m.atoms.forEach((a, i) => {
    const p = top(i);
    if (ids[i] !== undefined) { const l = members.get(p); if (l) l.push(ids[i]); else members.set(p, [ids[i]]); }
    if (a.enh?.type === 'and') { const g = a.enh.group ?? 1, s = andIn.get(g); if (s) s.add(p); else andIn.set(g, new Set([p])); }
  });
  if (m.absAsFlags) {
    // (written here, flag 0: a structure whose wedged centres not in an and or or group are all
    // abs had an Abs flag, beside one without; it comes back as that flag; review F1d-R04)
    const centres = new Map<number, number[]>();
    // (only beside an Abs structure, written as the absolute collection, is an and group one that the writer made)
    const mixed = m.atoms.some((a) => a.enh?.type === 'abs');
    for (const b of m.bonds) {
      if (!hasWedge(b)) continue;
      const l = centres.get(top(b.a));
      if (l) l.push(b.a); else centres.set(top(b.a), [b.a]);
    }
    // (and a label whose own centres, contracted into it, were all marked abs)
    m.atoms.forEach((a, k) => {
      if (!a.inner) return;
      const l = centres.get(top(k));
      if (l) l.push(k); else centres.set(top(k), [k]);
    });
    for (const [p, list] of centres) {
      // (an unflagged structure beside them, its wedged centres in an and group of their own, comes
      // back unflagged; while Preferences reads wedges alone as one enantiomer, it keeps the group,
      // which then says what the drawing would otherwise lose)
      const and = list.map((k) => m.atoms[k]?.enh);
      const g = and[0]?.type === 'and' ? and[0].group ?? 1 : null;
      if (g !== null && mixed && !keepGroups && chiralPrefs.unflagged === 'racemic' && and.every((e) => e?.type === 'and' && (e.group ?? 1) === g)
        && andIn.get(g)!.size === 1 && andIn.get(g)!.has(p)) {
        for (const k of list) if (ids[k] !== undefined) doc.updateAtom(ids[k], { enhStereo: undefined });
        continue;
      }
      const plain = list.filter((k) => !m.atoms[k]?.enh || m.atoms[k].enh!.type === 'abs');
      if (!plain.length || plain.some((k) => m.atoms[k]?.enh?.type !== 'abs' && m.atoms[k]?.inner !== 'abs')) continue;
      for (const k of plain) if (ids[k] !== undefined) doc.updateAtom(ids[k], { enhStereo: undefined });
      const atoms = members.get(p) ?? [];
      if (atoms.length) addChiralFlag(doc, atoms, 'Absolute');
    }
    return;
  }
  // (a flag of 0 needs nothing while wedges alone mean racemic, the default; while Preferences reads
  // them as one enantiomer, each such structure gets a Rac flag, so it isn't saved as absolute)
  // (only for a file's text: the chemistry engine writes 0 for every structure it makes, and a SMILES with @ is one enantiomer)
  const flag: ChiralFlag | null = absFlag(m) ? 'Absolute' : fromFile && !m.chiral && chiralPrefs.unflagged === 'absolute' ? 'Racemic' : null;
  if (!flag) return;
  // (a wedge describes a centre only on a single or 1½ bond (hasWedge): one read on a double bond, as a ChemDoodle file may have, is none)
  const wedged = new Set(m.bonds.filter((b) => wedgedCentre(m, b)).map((b) => top(b.a)));
  m.atoms.forEach((a, k) => { if (a.inner === 'unmarked') wedged.add(top(k)); });
  for (const p of wedged) {
    const atoms = members.get(p) ?? [];
    if (atoms.length) addChiralFlag(doc, atoms, flag);
  }
}

/**
 * Whether a molfile's chiral flag says something the drawing must keep: 1 (the wedges show the
 * absolute configuration) with a wedged centre, drawn or inside a label, not already marked abs, and or or. Drawn as an Abs
 * chiral flag; a flag of 0 needs nothing, as a drawing without an Abs flag is written with 0.
 */
function absFlag(m: FMol): boolean {
  return !!m.chiral && (m.bonds.some((b) => wedgedCentre(m, b)) || m.atoms.some((a) => a.inner === 'unmarked'));
}

/**
 * A structure to write in a format with stereo groups and no chiral flag (Marvin, Ketcher, CML): an
 * Abs flag as the abs mark on each wedged centre in no group of its own, as a Rac or Rel flag is
 * written as the and or or group of those centres (toMolfile).
 */
function absMarked(m: FMol): FMol {
  if (!absFlag(m)) return m;
  const at = new Set(m.bonds.filter((b) => wedgedCentre(m, b)).map((b) => b.a));
  return { ...m, atoms: m.atoms.map((a, i) => (at.has(i) ? { ...a, enh: { type: 'abs' as const } } : a)) };
}

/** A wedge or hash that describes a centre: on a single or 1½ bond, as the drawing reads it (stereoSense). */
function hasWedge(b: FBond): boolean {
  return (b.stereo === 'wedge' || b.stereo === 'hash') && (b.order === 1 || b.order === 1.5);
}

/** Such a wedge or hash, its centre in no stereo group. */
function wedgedCentre(m: FMol, b: FBond): boolean {
  return hasWedge(b) && !m.atoms[b.a]?.enh;
}

// ---------------------------------------------------------------- drawing → scene

/** What a format with no multicentre bond says of the hapto and variable attachment bonds left out. */
/** The note for quadruple bonds, which molfiles (and so these files) can't hold. */
export const quadrupleNote = (n: number | undefined): string[] => (n ? ['quadruple bonds written as single bonds (the file has no quadruple bond)'] : []);
/** The note for ionic and partial bonds, which molfiles (and so these files) can't hold: naming only the kinds left out. */
const ionicPartialNote = (got: { ionicLeft?: number; partialLeft?: number }) => {
  const kinds = [got.ionicLeft ? 'ionic' : '', got.partialLeft ? 'partial' : ''].filter((k) => k);
  if (!kinds.length) return [];
  const what = kinds.join(' and ');
  return [`${what} bonds left out (the file has no ${kinds.join(' or ')} bond)`];
};
/**
 * Bonds kept in a molfile as MDL's bond type 9 (MolExport.dativeKept and haptoKept): a coordination
 * bond, and a hapto or variable attachment bond, which has its end atoms with it. The type is in the
 * standard, but a program that reads the older types only stops at a file that holds one.
 */
/** The bonds a written structure holds as MDL's bond type 9, told apart: a coordination bond, and a hapto or variable attachment bond (ENDPTS). */
const typeNineOf = (mols: readonly FMol[]): { dative: number; hapto: number } => {
  const nine = mols.flatMap((m) => m.bonds.filter((b) => b.dative));
  const hapto = nine.filter((b) => b.endpts).length;
  return { dative: nine.length - hapto, hapto };
};

export const typeNineNote = (dative: number, hapto = 0): string[] => {
  const n = dative + hapto;
  if (!n) return [];
  const what = dative && hapto ? 'coordination and hapto bonds' : dative ? `coordination bond${dative === 1 ? '' : 's'}` : `hapto bond${hapto === 1 ? '' : 's'}`;
  return [`${n === 1 ? `the ${what} is` : `the ${n} ${what} are`} written as MDL bond type 9, which some programs can't open`];
};

/** The note for wedges from a label whose groups' sides nothing says, written as plain bonds (MolExport.wedgesUnsaid). */
const unsaidNote = (n: number | undefined): string[] => (n ? [`${n === 1 ? 'a wedge' : `${n} wedges`} from a label such as CMe(OH), or CHMe with its bonds in a straight line, written as ${n === 1 ? 'a plain bond' : 'plain bonds'} (nothing says which side each group is on)`] : []);
/** The note for a metal's partial bonds to atoms bonded to one another, which a molfile holds only as a hapto bond. */
const partialHaptoNote = (n: number | undefined): string[] => (n ? ['partial bonds from a metal to bonded atoms written as one hapto bond (the file has no partial bond)'] : []);
/**
 * A note for numbered repeat groups docToScene could not draw out (a count too large, a group with
 * no one way to repeat): these formats have no brackets, so each is written as its drawn unit
 * alone, not the molecule the label says (CH3-[CH2]2500-CH3 as propane).
 */
/** A polymer's repeat units written without their brackets and label (n+1), in a file that keeps some (`why`). */
const unitLabelsNote = (n: number, why: string) => (n ? [`${n} repeat unit${n === 1 ? '' : 's'} written without ${n === 1 ? 'its' : 'their'} brackets and label (${why}; ${keptIn(why)} keeps ${n === 1 ? 'it' : 'them'})`] : []);
const UNIT_UNCLEAR = 'a unit inside a group drawn out, or one whose atoms can\'t be told apart, has no brackets in this file';
/** Where the note says the brackets are kept: a MOL file holds no more than an SD or RXN file does, which left them out for UNIT_UNCLEAR or GROUP_UNCLEAR. */
const GROUP_UNCLEAR = 'this file can\'t hold the brackets';
const keptIn = (why: string) => (why === UNIT_UNCLEAR || why === GROUP_UNCLEAR ? 'a CDXML file' : 'a MOL or CDXML file');
const numberedLeftNote = (n: number, why = 'this file keeps no brackets') => (n ? [`${n} numbered repeat group${n === 1 ? '' : 's'} written as one unit, without ${n === 1 ? 'its' : 'their'} brackets and number: ${n === 1 ? 'it is' : 'they are'} too large to draw out, or ${n === 1 ? 'has' : 'have'} no one way to repeat, and ${why} (${keptIn(why)} keeps ${n === 1 ? 'it' : 'them'})`] : []);
/**
 * A note for arrows written as plain ones: these files keep an arrow as a plain, retrosynthetic,
 * equilibrium or resonance arrow and nothing else of it, so a no-go or dipole arrow, a dashed, bold
 * or wavy shaft, and a hollow or open head are lost.
 */
const plainArrowNote = (n: number) => (n ? [`${n === 1 ? 'an arrow' : `${n} arrows`} written as ${n === 1 ? 'a plain arrow' : 'plain arrows'}: a no-go, dipole, dashed, bold or wavy arrow, and a hollow or open head, ${n === 1 ? 'is' : 'are'} not kept by this file (a CDXML file keeps ${n === 1 ? 'it' : 'them'})`] : []);
/** A note for an equilibrium arrow in a file that holds which species are starting materials and products, and nothing of the arrow. */
const equilibriumNote = (n: number) => (n ? ['the reaction being an equilibrium is left out (this file holds which species are the starting materials and which the products, and nothing of the arrow itself)'] : []);
/**
 * The kind of arrow these files keep (plain, retrosynthetic, equilibrium or resonance), and whether more was said by its look: an
 * equilibrium arrow's own half heads, a resonance arrow's heads at both ends and a retrosynthetic one's open head are that kind.
 */
export function arrowHeld(r: Arrow): { kind: 'retro' | 'equilibrium' | 'resonance' | 'synthesis'; plain: boolean } {
  const kind = r.shaftSpacing ? 'retro' : r.equilibrium ? 'equilibrium' : r.tailStyle === 'full' ? 'resonance' : 'synthesis';
  // (a plain arrow drawn by the app itself may carry none of these: each missing one is the usual)
  const headStyle = r.headStyle ?? 'full', tailStyle = r.tailStyle ?? 'none';
  const heads = kind === 'equilibrium' ? headStyle !== 'halfLeft' && headStyle !== 'halfRight'
    : kind === 'resonance' ? headStyle !== 'full' : headStyle !== 'full' || tailStyle !== 'none';
  return { kind, plain: !!r.noGo || !!r.dipole || (r.line ?? 'solid') !== 'solid' || (kind !== 'retro' && (r.headType ?? 'solid') !== 'solid') || heads };
}
/**
 * What a step written by hand (Copy Reaction as RXN or as SMILES) leaves out of its arrow, as Save As RXN says it; `by` is
 * what it is written as, where that is no file.
 */
export function stepArrowNotes(r: Arrow, by = 'this file'): string[] {
  const { kind, plain } = arrowHeld(r);
  return [...equilibriumNote(kind === 'equilibrium' ? 1 : 0), ...plainArrowNote(plain ? 1 : 0)].map((n) => n.replace('this file', by));
}
/** What a step's arrow says that its species written as a reaction SMILES don't, in a few words ('' for an ordinary arrow). */
export function arrowWords(r: Arrow): string {
  const kind = r.shaftSpacing ? 'retrosynthetic' : r.equilibrium ? 'equilibrium' : r.tailStyle === 'full' ? 'resonance' : '';
  return [r.noGo ? 'no-go, crossed out: the reaction does not take place' : '', r.dipole ? 'dipole' : '', r.line && r.line !== 'solid' ? r.line : '', kind !== 'retrosynthetic' && r.headType && r.headType !== 'solid' ? `${r.headType} head` : '', kind].filter(Boolean).join(', ');
}
/** A note for arrows a file holds no place for at all (CML: one outside a reaction). */
const arrowsLeftNote = (n: number) => (n ? [`${n === 1 ? 'an arrow' : `${n} arrows`} outside the reaction left out (this file keeps an arrow only as a reaction)`] : []);
/** A note for + signs a file holds no place for (CML: one outside a reaction). */
const plusLeftNote = (n: number) => (n > 0 ? [`${n === 1 ? 'a + sign' : `${n} + signs`} outside the reaction left out (this file keeps structures and one reaction)`] : []);
/** A note for structures a file leaves out: an RXN file holds the first reaction step alone. */
const molsOutsideNote = (n: number) => (n ? [`${n === 1 ? 'a structure' : `${n} structures`} drawn away from the reaction left out (an RXN file holds the first reaction step alone)`] : []);
const multicentreNote = (n: number) => (n ? ['hapto (η) and variable attachment bonds left out, a hapto complex written as ions (Cp⁻, Fe²⁺) instead (the format has no multicenter bond)'] : []);

/**
 * The drawing's structures, straight arrows, + signs and text, in bond-length units with y upwards.
 * Hapto and variable attachment bonds are kept (as molfile multicentre bonds) only with
 * `multicentres`; otherwise left out (a hapto complex then in the engine's ionic form) and counted in `multicentreLeft`.
 * With `partials` (a CML file, which has them), partial bonds are kept, as order 0.5.
 * With `repeatUnits` (a Ketcher, Marvin, SD or RXN file, which keep them), the repeat groups not drawn out come as FMol.units.
 */
export function docToScene(doc: Doc, o: { multicentres?: boolean; textSpecies?: boolean; repeatUnits?: 'ket' | 'mrv' | 'mol'; partials?: boolean } = {}): { scene: FScene; unknown: string[]; unknownInStep: string[]; step: boolean; stepArrow?: number; multicentreLeft: number; quadrupleLeft: number; ionicLeft: number; partialLeft: number; wedgesUnsaid: number; wedgesUnsaidInStep: number; partialAsHapto: number; ionicLeftInStep: number; partialLeftInStep: number; partialAsHaptoInStep: number; quadrupleLeftInStep: number; numberedLeft: number; numberedLeftInStep: number; repeatsDrawnOut: number; repeatsDrawnOutInStep: number; unitLabelsLeft: number; unitLabelsLeftInStep: number; unitLabelsUnclear: number; hiddenText: number; arrowsPlain: number; arrowsPlainInStep: number; textLeft?: string[] } {
  let multicentreLeft = 0, quadrupleLeft = 0, ionicLeft = 0, partialLeft = 0, wedgesUnsaid = 0, wedgesUnsaidInStep = 0, partialAsHapto = 0;
  // (those of the first step's structures apart, for an RXN file, which holds only them)
  let ionicLeftInStep = 0, partialLeftInStep = 0, partialAsHaptoInStep = 0, quadrupleLeftInStep = 0;
  // (each group left undrawn once, by its labelled bracket, however many structures it is round;
  // and those of the first step's structures apart, for an RXN file, which holds only them;
  // outside review of #1285)
  const numberedSeen = new Set<number>(), numberedInStep = new Set<number>();
  let repeatsDrawnOut = 0, repeatsDrawnOutInStep = 0;
  // (a polymer's repeat units the file has no place for: unitsFit)
  const unitLabelsLeft = new Set<number>(), unitLabelsInStep = new Set<number>();
  // (those of them no molfile has either: in a group drawn out, or with atoms that can't be told apart)
  const unitLabelsUnclear = new Set<number>();
  const multicentres = !!o.multicentres;
  const scene: FScene = { mols: [], arrows: [], pluses: [], texts: [], unit: 1 };
  // (and, for an RXN file, those of the first step's structures apart)
  const unknown = new Set<string>(), unknownInStep = new Set<string>();
  const m = plainMeasure(doc);
  // (hidden structures and arrows too: a file keeps what is hidden)
  const items = schemeItems(doc, m, { keepHidden: true });
  const steps = reactionSteps(doc, items, { keepHidden: true });
  const find = itemFinder(items);
  // a structure's role in the first step it is in
  const roleOf = new Map<string, FRole>();
  const used = new Set<number>();
  const L = doc.style.bondLength || 14.4;
  const textMol = (capId: number, role?: FRole) => {
    const cap = doc.captions.get(capId);
    if (!cap) return null;
    const species = placeSpecies(doc, [cap], m);
    if (!species.length) return null;
    const ex = toMolfile(doc, [], plainText(cap.runs).trim(), { species, maps: true, files: true, v3000: true, multicentres });
    const mol = readMolfile(ex.molblock, { keepSup: true });
    return mol ? { ...mol, ...(role ? { role } : {}) } : null;
  };
  // (the first step that shows; a hidden one only where none does)
  const step = steps.find((x) => !arrowHidden(doc, x.arrow)) ?? steps[0];
  if (step) {
    const put = (refs: string[], role: FRole) => {
      for (const r of refs) {
        const it = find(r);
        if (!it || it.plus) continue;
        if (it.atoms.length) roleOf.set(it.ref, role);
        else if (it.caption !== undefined) {
          const mol = textMol(it.caption, role);
          if (mol) { scene.mols.push(mol); used.add(it.caption); }
        }
      }
    };
    put(step.roles.reactants, 'reactant');
    put([...step.roles.above, ...step.roles.below], 'agent');
    put(step.roles.products, 'product');
  }
  // (each structure's chiral flag, worked out once for the whole file; review F1c-R12)
  const owners = flagOwners(doc);
  // (brackets that only mark a transition state, a radical or a charge repeat nothing: no file has a place for them)
  // (nor for a loose hydrogen in a group's brackets, or a hydrogen bond across them: withoutStrays)
  const repeats = withoutStrays(doc, withoutIons(visibleRepeatGroups(doc)));
  // (one budget of atoms drawn out for the whole file, over every structure; outside review of #1285)
  const budget = { left: REPEAT_FILE_CAP };
  const grown: { was: { x1: number; y1: number; x2: number; y2: number }; by: { right: number; left: number; up: number; down: number }; mol: FMol }[] = [];
  for (const it of items) {
    if (!it.atoms.length) continue;
    // (atom-atom map numbers go too, so a mapped reaction stays mapped in RXN, Marvin and Ketcher
    // files; written as V3000, which holds everything a file can, and read back with the
    // abbreviations' atoms kept, for the writers to mark)
    // (each numbered repeat group drawn out, as Save As MOL and the Analysis panel have it: a scene
    // has no brackets to keep, so CH3-[CH2]4-CH3 is written as the hexane it is, never the propane
    // its drawn atoms alone are)
    const x = repeats.length ? expandNumbered(doc, it.atoms, repeats, budget) : null;
    // (one that can't be drawn out is written as its drawn unit alone, with nothing to say what it
    // stands for: counted, and said with the save; review of #1353)
    const numbered: number[] = [];
    let whole: RepeatGroup[] = [];
    if (repeats.length) {
      const mine = new Set(it.atoms);
      whole = x ? x.left : repeats.filter((g) => g.inner.some((id) => mine.has(id)));
      for (const g of whole) {
        if (g.count === null || g.count === 1 || !g.inner.length) continue;
        numbered.push(g.label.id);
      }
    }
    // (a group not drawn out, a polymer's n or a count too large, goes with its atoms to a file that keeps it)
    // (an SD or RXN file keeps every one, as a MOL file does: the numbered ones drawn out too)
    const keep = o.repeatUnits && (o.repeatUnits === 'mol' ? repeats : whole).length ? repeatsToWrite(doc, it.atoms, x, undefined, repeats).filter((g) => o.repeatUnits === 'mol' || g.kind === 'SRU') : [];
    const reps = keep.length ? { repeats: keep } : {};
    // (`groupsAcross`: a Rac or Rel flag's and/or group numbered across the drawing, each flagged
    // structure its own, as Marvin, Ketcher and CML documents keep one numbering for the whole
    // document: two racemates never both and1, which reads back as one; outside review of #1285)
    const ex = x ? toMolfile(x.doc, x.ids, '', { maps: true, files: true, v3000: true, flagOwners: owners, multicentres, groupsAcross: true, drawing: doc, ...reps })
      : toMolfile(doc, it.atoms, '', { maps: true, files: true, v3000: true, flagOwners: owners, multicentres, groupsAcross: true, ...reps });
    for (const u of ex.unknownLabels) { unknown.add(u); if (roleOf.has(it.ref)) unknownInStep.add(u); }
    multicentreLeft += ex.multicentreLeft ?? 0;
    quadrupleLeft += ex.quadrupleAsSingle ?? 0;
    ionicLeft += ex.ionicLeft ?? 0;
    if (!o.partials) partialLeft += ex.partialLeft ?? 0;
    wedgesUnsaid += ex.wedgesUnsaid ?? 0;
    partialAsHapto += ex.partialAsHapto ?? 0;
    if (roleOf.has(it.ref)) { wedgesUnsaidInStep += ex.wedgesUnsaid ?? 0; ionicLeftInStep += ex.ionicLeft ?? 0; partialLeftInStep += ex.partialLeft ?? 0; partialAsHaptoInStep += ex.partialAsHapto ?? 0; quadrupleLeftInStep += ex.quadrupleAsSingle ?? 0; }
    const mol = readMolfile(ex.molblock, { keepSup: true });
    if (mol && o.partials) for (const [a, b] of ex.partials ?? []) mol.bonds.push({ a, b, order: PARTIAL });
    // (the numbered ones the file won't keep: one whose units can't be told apart in the molfile isn't in it)
    // (nor one the format has no place for: unitsFit)
    const kept = new Set<number>(), found = new Set<number>();
    if (mol && o.repeatUnits === 'mol') {
      const left = keep.filter((g) => g.kind === 'SRU'), got = (mol.groups ?? []).filter((g) => g.kind === 'SRU' && g.atoms.length);
      if (got.length === left.length) for (const g of left) kept.add(g.id!);
      delete mol.units;
    } else if (mol?.units && o.repeatUnits && o.repeatUnits !== 'mol') {
      const fits = unitsFit(mol, o.repeatUnits);
      if (mol.units.length === keep.length) keep.forEach((g, k) => { found.add(g.id!); if (fits[k]) kept.add(g.id!); });
      mol.units = mol.units.filter((_, k) => fits[k]);
    }
    // (numbered groups inside one another: drawn out in full, with no brackets in a molfile, SD or RXN file)
    const nested = x?.drawn.filter((d) => d.nested).length ?? 0;
    repeatsDrawnOut += nested;
    if (roleOf.has(it.ref)) repeatsDrawnOutInStep += nested;
    for (const id of numbered) if (!kept.has(id)) { numberedSeen.add(id); if (roleOf.has(it.ref)) numberedInStep.add(id); }
    // (a polymer's n: a file with no place for brackets keeps none of them)
    for (const g of whole) {
      if (!g.inner.length || g.count !== null || kept.has(g.label.id)) continue;
      unitLabelsLeft.add(g.label.id);
      if (!found.has(g.label.id)) unitLabelsUnclear.add(g.label.id);
      if (roleOf.has(it.ref)) unitLabelsInStep.add(g.label.id);
    }
    if (!mol || !mol.atoms.length) continue;
    const role = roleOf.get(it.ref);
    const placed = role ? { ...mol, role } : mol;
    scene.mols.push(placed);
    // (a structure drawn out longer than drawn: how far it grew past its drawn atoms, for what is beside it to move clear)
    if (x) {
      const was = fileBox(it.atoms.map((id) => doc.atoms.get(id)!).map((a) => ({ x: a.x / L, y: -a.y / L })));
      const now = fileBox(mol.atoms);
      if (was && now) grown.push({ was, by: { right: Math.max(0, now.x2 - was.x2), left: Math.max(0, was.x1 - now.x1), up: Math.max(0, now.y2 - was.y2), down: Math.max(0, was.y1 - now.y1) }, mol: placed });
    }
  }
  // (the first step's own arrow, by its place among the straight arrows: none when it is curved or
  // glued, which aren't written; review F107)
  let stepArrow: number | undefined;
  let arrowsPlain = 0, arrowsPlainInStep = 0;
  for (const r of doc.arrows.values()) {
    if (r.sweep || r.bez?.length || r.from || r.to) continue;
    if (step && r === step.arrow) stepArrow = scene.arrows.length;
    const { kind, plain } = arrowHeld(r);
    if (plain) {
      arrowsPlain++;
      if (step && r === step.arrow) arrowsPlainInStep++;
    }
    scene.arrows.push({ x1: r.tail.x / L, y1: -r.tail.y / L, x2: r.head.x / L, y2: -r.head.y / L, kind });
  }
  // (with `textSpecies`, for an SD file, which holds structures only: text read as chemistry
  // outside the first step a structure too, as it is in the step and as Save As MOL has it)
  // (one set to Chemical that can't be read as a structure is named in a note: textLeft)
  const textLeft: string[] = [];
  if (o.textSpecies) {
    for (const it of items) {
      if (it.caption === undefined || it.plus || used.has(it.caption)) continue;
      const mol = textMol(it.caption);
      if (mol) { scene.mols.push(mol); used.add(it.caption); }
      // (not one in a hidden figure, which isn't drawn nor read; outside review of PR #1318)
      else {
        const c = doc.captions.get(it.caption);
        const r = c?.chem ? captionReading(doc, c) : null;
        if (c && r && !r.species && r.why === 'unread') textLeft.push(plainText(c.runs).trim());
      }
    }
  }
  let hiddenText = 0;
  for (const it of items) {
    if (it.caption === undefined || used.has(it.caption)) continue;
    // (not a hidden note or +: these formats can't hide text, so it would show; counted, and said with the save)
    if (it.hidden) { hiddenText++; continue; }
    const c = doc.captions.get(it.caption)!;
    const cx = (it.box.x1 + it.box.x2) / 2 / L, cy = -(it.box.y1 + it.box.y2) / 2 / L;
    if (it.plus) scene.pluses.push({ x: cx, y: cy });
    else scene.texts.push({ x: cx, y: cy, text: plainText(c.runs).trim() });
  }
  if (grown.length) moveClearOfGrown(scene, grown);
  return { scene, unknown: [...unknown], unknownInStep: [...unknownInStep], step: !!step, ...(stepArrow !== undefined ? { stepArrow } : {}), multicentreLeft, quadrupleLeft, ionicLeft, partialLeft, wedgesUnsaid, wedgesUnsaidInStep, partialAsHapto, ionicLeftInStep, partialLeftInStep, partialAsHaptoInStep, quadrupleLeftInStep, numberedLeft: numberedSeen.size, numberedLeftInStep: numberedInStep.size, repeatsDrawnOut, repeatsDrawnOutInStep, unitLabelsLeft: unitLabelsLeft.size, unitLabelsLeftInStep: unitLabelsInStep.size, unitLabelsUnclear: unitLabelsUnclear.size, hiddenText, arrowsPlain, arrowsPlainInStep, ...(textLeft.length ? { textLeft } : {}) };
}

/** The box round these points (file units), or null for none. */
function fileBox(ps: readonly { x: number; y: number }[]): { x1: number; y1: number; x2: number; y2: number } | null {
  if (!ps.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of ps) { if (p.x < x1) x1 = p.x; if (p.x > x2) x2 = p.x; if (p.y < y1) y1 = p.y; if (p.y > y2) y2 = p.y; }
  return { x1, y1, x2, y2 };
}

/**
 * A scene's structures drawn out longer than drawn (numbered repeat groups) push what lies past
 * them on that side along by as much as they grew, so the saved file's chain never runs into the
 * arrow, a + or the next structure beside it (CH3-[CH2]n-CH3 before an arrow; outside review of #1285).
 * Everything else is measured by where it was drawn; each grown structure is moved by the others.
 */
function moveClearOfGrown(scene: FScene, grown: { was: { x1: number; y1: number; x2: number; y2: number }; by: { right: number; left: number; up: number; down: number }; mol: FMol }[]): void {
  const shift = (x: number, y: number, own?: FMol) => {
    let dx = 0, dy = 0;
    for (const g of grown) {
      if (g.mol === own) continue;
      if (x > g.was.x2) dx += g.by.right; else if (x < g.was.x1) dx -= g.by.left;
      if (y > g.was.y2) dy += g.by.up; else if (y < g.was.y1) dy -= g.by.down;
    }
    return { dx, dy };
  };
  // (each molecule by its centre as drawn: a grown one by its drawn atoms' box, the others by their own)
  const moves = scene.mols.map((m) => {
    const g = grown.find((t) => t.mol === m);
    const b = g ? g.was : fileBox(m.atoms);
    return b ? shift((b.x1 + b.x2) / 2, (b.y1 + b.y2) / 2, m) : { dx: 0, dy: 0 };
  });
  scene.mols.forEach((m, i) => {
    const { dx, dy } = moves[i];
    if (!dx && !dy) return;
    for (const a of m.atoms) { a.x += dx; a.y += dy; }
    for (const r of [...m.repeats ?? [], ...m.groups ?? []]) r.brackets = r.brackets.map(([x1, y1, x2, y2]) => [x1 + dx, y1 + dy, x2 + dx, y2 + dy]);
  });
  for (const r of scene.arrows) {
    const t = shift(r.x1, r.y1), h = shift(r.x2, r.y2);
    r.x1 += t.dx; r.y1 += t.dy; r.x2 += h.dx; r.y2 += h.dy;
  }
  for (const p of [...scene.pluses, ...scene.texts]) { const d = shift(p.x, p.y); p.x += d.dx; p.y += d.dy; }
}

/** What a CML or Marvin file can't hold of these molecules, said as notes (review F547). */
function bondNotes(mols: FMol[], dativeKept: boolean): string[] {
  const bonds = mols.flatMap((m) => m.bonds);
  return [
    // (plain CML's own bondStereo has W, H, C and T only (CML schema 2.4): a crossed double bond is
    // written in Marvin's MDL form, which other CML readers can take as a plain double bond)
    ...(!dativeKept && bonds.some((b) => b.order === 2 && b.stereo === 'wavy') ? ['Double (Either) bonds written as Marvin writes them, which other programs reading CML may show as plain double bonds'] : []),
    ...(bonds.some((b) => b.hbond) ? ['hydrogen bonds written as single bonds (the format has no hydrogen bond)'] : []),
    ...(!dativeKept && bonds.some((b) => b.dative) ? ['dative bonds written as single bonds (plain CML has no dative bond)'] : []),
  ];
}

// ---------------------------------------------------------------- writers

const fx = (v: number, d = 4) => (Math.abs(v) < 5e-5 ? 0 : v).toFixed(d);

/**
 * Molecules as molfile atoms and bonds (atoms counted from 0 across them all), with their
 * abbreviations as superatom S-groups and the chiral flag (BIOVIA CTfile Formats). R1, R2 are R#
 * atoms with their numbers; other labels that aren't elements are "*" atoms with the label as
 * their alias (an A line in V2000, the atom's type in V3000).
 */
function ctabOf(mols: FMol[]): [MAtom[], MBond[], CtabExtra] {
  const atoms: MAtom[] = [];
  const bonds: MBond[] = [];
  const sgroups: MSgroup[] = [];
  const repeats: MRepeat[] = [];
  let chiral = false;
  for (const m of mols) {
    const o = atoms.length;
    // (each atom's bonds added up once for the molecule, not by going through every bond per atom)
    const sums = bondSums(m.bonds);
    for (const [i, a] of m.atoms.entries()) {
      const z = a.label ? undefined : elementNumber(a.sym);
      const rg = z === undefined ? numberedRGroup(a.sym) : null;
      const sym = z !== undefined ? a.sym : rg ? 'R#' : '*';
      // (hydrogens the drawing states, as the atom's valence: V2000 vvv, V3000 VAL=)
      const val = a.hCount !== undefined && z !== undefined ? a.hCount + Math.round(sums.get(i) ?? 0) : undefined;
      atoms.push({
        sym, x: a.x, y: a.y, charge: a.charge ?? 0, iso: a.iso ?? 0, rad: a.rad ?? 0, map: a.map ?? 0, ...(val !== undefined ? { val } : {}),
        ...(rg ? { rg: +rg[1] } : z === undefined && a.sym !== '*' ? { alias: a.sym } : {}), ...(a.enh ? { enh: a.enh } : {}),
      });
    }
    const byAtom = bondsByAtom(m.bonds);
    for (const [k, b] of m.bonds.entries()) {
      bonds.push({ a: b.a + o, b: b.b + o, order: b.dative ? 9 : b.hbond ? 10 : b.order === 1.5 ? 4 : b.order === 0.5 ? 1 : b.order,
        stereo: b.stereo === 'wedge' ? 1 : b.stereo === 'hash' ? 6 : b.stereo === 'wavy' ? (b.order === 2 ? (inSmallRing(m, k, byAtom) ? 0 : 3) : 4) : 0,
        ...(b.endpts ? { endpts: b.endpts.map((k) => k + o), attach: b.attach === 'any' ? 'ANY' as const : 'ALL' as const } : {}) });
    }
    for (const g of m.sup ?? []) sgroups.push({ atoms: g.atoms.map((k) => k + o), label: g.label });
    for (const g of m.groups ?? []) repeats.push({ ...g, atoms: g.atoms.map((k) => k + o), parents: g.parents.map((k) => k + o) });
    if (m.chiral) chiral = true;
  }
  return [atoms, bonds, { sgroups, chiral, ...(repeats.length ? { repeats } : {}) }];
}

/**
 * Molecules → one molfile: V2000, or V3000 when asked, when there are more than 999 atoms or
 * bonds, or when it holds what V2000 can't (coordination or hydrogen bonds, and/or stereo groups;
 * `because` says which).
 */
function molblockOf(mols: FMol[], name = '', v3000 = false): { text: string; because: string | null } {
  const [atoms, bonds, extra] = ctabOf(mols);
  // (its title on one line, never one an SD reader takes for a record's end: sd-text.ts)
  const head = [sdTitle(name), molProgramLine(), ''];
  const because = v3000 ? null : needsV3000(atoms, bonds);
  if (v3000 || because || atoms.length > 999 || bonds.length > 999) return { text: v3000Molfile(head, atoms, bonds, extra), because };
  return { text: v2000Molfile(head, atoms, bonds, extra), because: null };
}

/** A note for a file written as V3000 although V2000 was asked for. */
const v3000Note = (because: string | null | undefined) => (because ? [`written as V3000, since V2000 can't hold ${because}`] : []);

/** How molfiles, SD and RXN files are written: V2000 (the most widely read) unless asked for V3000 or too big for it. */
export interface CtabOptions { v3000?: boolean; /** Atoms written in the drawing's own order (see MolfileOptions.keepOrder). */ keepOrder?: boolean }

/**
 * What a chemistry file writer gives: the text, labels kept as text rather than read as chemistry,
 * and notes on what the file holds differently from the drawing (said with the save, never stopping it).
 */
export interface WrittenChem { text: string; unknown: string[]; notes?: string[]; /** A molfile's atoms in the file's order: each one's drawn atom id (see MolExport.map). */ map?: number[] }

/**
 * Atoms of a drawing (and text read as chemistry) as a molfile for another program, with the
 * options every molfile export shares (Save As MOL, Copy as Molfile Text, Export Molfile, the
 * MDLCT clipboard): atom-atom maps, labels as superatom groups and aliases, dative and hydrogen
 * bonds, hapto and variable attachment bonds, enhanced stereo and the chiral flag. `species`
 * defaults to every text box read as chemistry when all the drawing's atoms are written.
 */
export function molfileToSave(doc: Doc, ids: number[], name = '', o: CtabOptions & Pick<MolfileOptions, 'species' | 'held' | 'flagOwners'> = {}): MolExport {
  const species = o.species ?? (ids.length === doc.atoms.size ? drawingSpecies(doc) : []);
  const ex = savedMolfile(doc, ids, name, { species, maps: true, ...(o.held ? { held: o.held } : {}), ...(o.flagOwners ? { flagOwners: o.flagOwners } : {}), ...(o.v3000 ? { v3000: true } : {}), ...(o.keepOrder ? { keepOrder: true } : {}) });
  const chargeLeft = ids.length && species.some(isIon) ? molCharge(ex.molblock) : 0;
  return chargeLeft ? { ...ex, chargeLeft } : ex;
}

/**
 * What a molfile written from a drawing holds differently from it (written as V3000, quadruple bonds written single,
 * ionic and partial bonds left out), in words: every path that gives molfile text (Save As, Copy as Molfile Text, Export
 * Molfile, Batch Convert, the command line, a sheet's SD file) says these the same way.
 */
export function molExportNotes(ex: Pick<MolExport, 'v3000Because' | 'quadrupleAsSingle' | 'ionicLeft' | 'partialLeft' | 'wedgesUnsaid' | 'partialAsHapto' | 'dativeKept' | 'haptoKept' | 'titleCut' | 'repeatsDropped' | 'repeatsDrawnOut' | 'unitLabelsDropped' | 'chargeLeft'>): string[] {
  return [...v3000Note(ex.v3000Because), ...quadrupleNote(ex.quadrupleAsSingle), ...ionicPartialNote(ex), ...unsaidNote(ex.wedgesUnsaid), ...partialHaptoNote(ex.partialAsHapto), ...typeNineNote(ex.dativeKept ?? 0, ex.haptoKept ?? 0), ...droppedNote(ex.repeatsDropped ?? 0), ...nestedNote(ex.repeatsDrawnOut ?? 0), ...droppedUnitNote(ex.unitLabelsDropped ?? 0), ...chargeLeftNote(ex.chargeLeft ?? 0), ...titleCutNote(ex.titleCut)];
}

/** The charge left over where a typed ion doesn't balance the structures (MolExport.chargeLeft), in words. */
const chargeLeftNote = (q: number) => (q ? [`the charges don't balance (${signedCharge(q)} left over): the ions are written as drawn`] : []);

/** A molfile's numbered repeat groups held in one drawn out, too large to draw out themselves (MolExport.repeatsDropped), in words. */
const droppedNote = (n: number) => (n ? [`${n} numbered repeat group${n === 1 ? '' : 's'} inside a group drawn out written as one unit, without ${n === 1 ? 'its' : 'their'} brackets and number: ${n === 1 ? 'it is' : 'they are'} too large to draw out (a CDXML file keeps ${n === 1 ? 'it' : 'them'})`] : []);

/** Numbered repeat groups inside one another, which a molfile, SD or RXN file has drawn out in full with no brackets, in words. */
const nestedNote = (n: number) => (n ? [`${n} numbered repeat groups, one inside another, drawn out in full without their brackets and numbers (a CDXML file keeps them)`] : []);
/** A polymer's repeat units (n) in a group a molfile has drawn out (MolExport.unitLabelsDropped), in words. */
const droppedUnitNote = (n: number) => (n ? [`${n} repeat unit${n === 1 ? '' : 's'} inside a group drawn out written without ${n === 1 ? 'its' : 'their'} brackets and label (a CDXML file keeps ${n === 1 ? 'it' : 'them'})`] : []);

/** What molNoteSentences reads from each molfile written. */
export type MolNoteSource = Pick<MolExport, 'v3000Because' | 'quadrupleAsSingle' | 'ionicLeft' | 'partialLeft' | 'wedgesUnsaid' | 'partialAsHapto' | 'dativeKept' | 'haptoKept' | 'titleCut' | 'repeatsDropped' | 'repeatsDrawnOut' | 'unitLabelsDropped' | 'chargeLeft'> & { unknownLabels?: string[] };

/**
 * The same as molExportNotes, with the labels kept as text, as whole sentences for the message after molfile text is
 * copied or saved (Copy as Molfile Text, Export Molfile, Batch Convert, a sheet saved as an SD file): each said once,
 * with how many of the structures it happened to when there were several. Worded for a file or the clipboard alike.
 */
export function molNoteSentences(exs: readonly MolNoteSource[], opts: { v3000?: boolean } = {}): string[] {
  const all = exs.length;
  const of = (n: number) => (all > 1 ? ` in ${n} structure${n === 1 ? '' : 's'}` : '');
  const out: string[] = [];
  const unknown = [...new Set(exs.flatMap((e) => e.unknownLabels ?? []))];
  if (unknown.length) out.push(`Kept as text, not read as chemistry: ${unknown.join(', ')}.`);
  if (opts.v3000 !== false) {
    const because = new Map<string, number>();
    for (const e of exs) if (e.v3000Because) because.set(e.v3000Because, (because.get(e.v3000Because) ?? 0) + 1);
    for (const [b, n] of because) out.push(all > 1 ? `${n} structure${n === 1 ? ' was' : 's were'} written as V3000, since V2000 can't hold ${b}.` : `Written as V3000, since V2000 can't hold ${b}.`);
  }
  const quad = exs.filter((e) => e.quadrupleAsSingle).length;
  if (quad) out.push(`Quadruple bonds were written as single bonds${of(quad)}, since molfiles have no quadruple bond.`);
  const ionic = exs.some((e) => e.ionicLeft), partial = exs.some((e) => e.partialLeft);
  const left = exs.filter((e) => e.ionicLeft || e.partialLeft).length;
  if (left) {
    const kinds = [ionic ? 'ionic' : '', partial ? 'partial' : ''].filter(Boolean);
    const what = kinds.join(' and ');
    out.push(`${what[0].toUpperCase()}${what.slice(1)} bonds were left out${of(left)}, since molfiles have no ${kinds.join(' or ')} bond.`);
  }
  const unsaid = exs.reduce((t, e) => t + (e.wedgesUnsaid ?? 0), 0);
  if (unsaid) out.push(`${unsaid === 1 ? 'A wedge' : `${unsaid} wedges`} from a label such as CMe(OH), or CHMe with its bonds in a straight line, ${unsaid === 1 ? 'was written as a plain bond' : 'were written as plain bonds'}, since nothing says which side each group is on.`);
  const nine = exs.reduce((t, e) => t + (e.dativeKept ?? 0) + (e.haptoKept ?? 0), 0);
  if (nine) {
    const d = exs.reduce((t, e) => t + (e.dativeKept ?? 0), 0), h = nine - d;
    const what = d && h ? 'Coordination and hapto bonds' : d ? `Coordination bond${d === 1 ? '' : 's'}` : `Hapto bond${h === 1 ? '' : 's'}`;
    out.push(`${what} ${nine === 1 ? 'was' : 'were'} written as MDL bond type 9, which some programs can't open.`);
  }
  const cut = exs.filter((e) => e.titleCut).length;
  if (cut) out.push(`${cut === 1 && all === 1 ? 'The name was' : `${cut} name${cut === 1 ? ' was' : 's were'}`} shortened to the 80 characters a file's title line holds.`);
  const hapto = exs.filter((e) => e.partialAsHapto).length;
  if (hapto) out.push(`Partial bonds from a metal to bonded atoms were written as one hapto bond${of(hapto)}, since molfiles have no partial bond.`);
  const dropped = exs.reduce((t, e) => t + (e.repeatsDropped ?? 0), 0);
  if (dropped) out.push(`${dropped} numbered repeat group${dropped === 1 ? '' : 's'} inside a group drawn out ${dropped === 1 ? 'was' : 'were'} written as one unit, without ${dropped === 1 ? 'its' : 'their'} brackets and number, since ${dropped === 1 ? 'it is' : 'they are'} too large to draw out.`);
  const drawnOut = exs.reduce((t, e) => t + (e.repeatsDrawnOut ?? 0), 0);
  if (drawnOut) out.push(`${drawnOut} numbered repeat groups, one inside another, were drawn out in full without their brackets and numbers.`);
  const letters = exs.reduce((t, e) => t + (e.unitLabelsDropped ?? 0), 0);
  if (letters) out.push(`${letters} repeat unit${letters === 1 ? '' : 's'} inside a group drawn out ${letters === 1 ? 'was' : 'were'} written without ${letters === 1 ? 'its' : 'their'} brackets and label.`);
  const unbalanced = exs.filter((e) => e.chargeLeft);
  if (unbalanced.length) out.push(`The charges don't balance${all > 1 ? of(unbalanced.length) : ` (${signedCharge(unbalanced[0].chargeLeft!)} left over)`}. The ions were written as drawn.`);
  return out;
}

/**
 * The message after molfile text is copied or saved (Copy as Molfile Text, Export Molfile): `done` ("Copied as molfile
 * text", "Saved x.mol"), then what the molfile holds differently from the drawing, as sentences of their own.
 */
export function molfileNote(done: string, ex: MolNoteSource): string {
  const said = molNoteSentences([ex]);
  return said.length ? `${done}. ${said.join(' ')}` : `${done}.`;
}

/**
 * A name longer than a file's title line, which holds 80 characters (CTfile formats), in words:
 * a MOL or RXN file has no data items, so the whole name has nowhere else to go (an SD file writes
 * it whole in a Full Name item and says nothing).
 */
export const titleCutNote = (cut: boolean | undefined) => (cut ? ['the name was shortened to the 80 characters a file\'s title line holds'] : []);

/** A drawing as a molfile: all its structures (and text read as chemistry) in one. */
export function writeMolFile(doc: Doc, name = '', o: CtabOptions = {}): WrittenChem {
  const ex = molfileToSave(doc, [...doc.atoms.keys()], name, o);
  return { text: ex.molblock, unknown: ex.unknownLabels, notes: molExportNotes(ex), map: ex.map };
}

/** A drawing as an SD file: each structure a record of its own (a record V2000 can't hold written as V3000). */
export function writeSdfFile(doc: Doc, o: CtabOptions = {}): WrittenChem {
  const { scene, unknown, quadrupleLeft, ...left } = docToScene(doc, { multicentres: true, textSpecies: true, repeatUnits: 'mol' });
  const recs = scene.mols.map((m, i) => molblockOf([m], m.name ?? `Structure ${i + 1}`, o.v3000));
  const because = [...new Set(recs.map((r) => r.because).filter((b): b is string => !!b))].join('; ');
  const nine = typeNineOf(scene.mols);
  return { text: recs.map((r) => r.text + '$$$$\n').join(''), unknown, notes: [...(because ? [`structures with ${because} written as V3000, since V2000 can't hold them`] : []), ...quadrupleNote(quadrupleLeft), ...ionicPartialNote(left), ...unsaidNote(left.wedgesUnsaid), ...partialHaptoNote(left.partialAsHapto), ...numberedLeftNote(left.numberedLeft, GROUP_UNCLEAR), ...unitLabelsNote(left.unitLabelsLeft, UNIT_UNCLEAR), ...nestedNote(left.repeatsDrawnOut), ...typeNineNote(nine.dative, nine.hapto), ...textLeftNote(left.textLeft)] };
}

/** Hidden text left out of a Marvin or Ketcher file, which can't hide text. */
const hiddenTextNote = (n: number) => (n ? [`${n} hidden text box${n === 1 ? ' was' : 'es were'} left out (this file type can't hide text)`] : []);

/** Text marked as chemistry that couldn't be read as a structure, left out of an SD file, which holds structures only. */
const textLeftNote = (t: string[] | undefined) => (t?.length ? [`text set to Chemical that can't be read as a structure was left out: ${t.map((x) => `"${x.length > 40 ? x.slice(0, 40) + '…' : x}"`).join(', ')}`] : []);

/**
 * Line 3 of an RXN file's header (BIOVIA CTfile Formats, RXN header block): the user's initials
 * (6 columns), then the program name (9 columns), which "Chemweave" fills.
 */
const RXN_PROGRAM_LINE = '      Chemweave';

/** A drawing's first reaction step as an RXN file; throws when there is none. */
export function writeRxnFile(doc: Doc, name = '', o: CtabOptions = {}): WrittenChem {
  // (the notes count only the first step's structures, which the file holds: a label, or a quadruple, ionic or
  // partial bond of a structure beside the reaction is not left out of it. Multicentre bonds are kept)
  const { scene, unknownInStep: unknown, step, ...left } = docToScene(doc, { multicentres: true, repeatUnits: 'mol' });
  const quadrupleLeft = left.quadrupleLeftInStep;
  if (!step) throw new Error('There is no reaction to save as RXN: draw the starting materials, an arrow and the products.');
  const of = (role: FRole) => scene.mols.filter((m) => m.role === role);
  const r = of('reactant'), p = of('product'), a = of('agent');
  const nine = typeNineOf([...r, ...p, ...a]);
  // (the file holds the first step alone: a structure drawn away from the reaction, and the arrow
  // being an equilibrium, have no place in it and are said)
  const outside = scene.mols.filter((m) => !m.role).length;
  const equilibrium = left.stepArrow !== undefined && scene.arrows[left.stepArrow]?.kind === 'equilibrium' ? 1 : 0;
  const stepLeft = [...molsOutsideNote(outside), ...equilibriumNote(equilibrium), ...plainArrowNote(left.arrowsPlainInStep),
    ...typeNineNote(nine.dative, nine.hapto)];
  const i3 = (n: number) => String(n).padStart(3);
  const because = o.v3000 ? null : [...new Set([...r, ...p, ...a].map((m) => needsV3000(...ctabOf([m]).slice(0, 2) as [MAtom[], MBond[]])).filter((b): b is string => !!b))].join('; ') || null;
  // (the counts line has three columns for each number: V3000 for a step of 1000 species or more, as for a molecule of 1000 atoms or more)
  if (o.v3000 || because || r.length > 999 || p.length > 999 || a.length > 999 || [...r, ...p, ...a].some((m) => m.atoms.length > 999 || m.bonds.length > 999)) {
    // $RXN V3000: the molecules' connection tables inside REACTANT, PRODUCT and AGENT blocks
    const block = (tag: string, ms: FMol[]) => ms.length ? [`M  V30 BEGIN ${tag}`, ...ms.flatMap((m) => v3000Ctab(...ctabOf([m]))), `M  V30 END ${tag}`] : [];
    const text = [`$RXN V3000`, sdTitle(name), RXN_PROGRAM_LINE, '', `M  V30 COUNTS ${r.length} ${p.length}${a.length ? ` ${a.length}` : ''}`,
      ...block('REACTANT', r), ...block('PRODUCT', p), ...block('AGENT', a), 'M  END', ''].join('\n');
    return { text, unknown, notes: [...stepLeft, ...v3000Note(because ?? (r.length > 999 || p.length > 999 || a.length > 999 ? 'more than 999 molecules in one part of a reaction' : null)), ...quadrupleNote(quadrupleLeft), ...ionicPartialNote({ ionicLeft: left.ionicLeftInStep, partialLeft: left.partialLeftInStep }), ...unsaidNote(left.wedgesUnsaidInStep), ...partialHaptoNote(left.partialAsHaptoInStep), ...numberedLeftNote(left.numberedLeftInStep, GROUP_UNCLEAR), ...unitLabelsNote(left.unitLabelsLeftInStep, UNIT_UNCLEAR), ...nestedNote(left.repeatsDrawnOutInStep), ...titleCutNote(titleCut(name))] };
  }
  const text = `$RXN\n${sdTitle(name)}\n${RXN_PROGRAM_LINE}\n\n${i3(r.length)}${i3(p.length)}${a.length ? i3(a.length) : ''}\n` + [...r, ...p, ...a].map((m) => '$MOL\n' + molblockOf([m], m.name ?? '').text).join('');
  const notes = [...stepLeft, ...quadrupleNote(quadrupleLeft), ...ionicPartialNote({ ionicLeft: left.ionicLeftInStep, partialLeft: left.partialLeftInStep }), ...unsaidNote(left.wedgesUnsaidInStep), ...partialHaptoNote(left.partialAsHaptoInStep), ...numberedLeftNote(left.numberedLeftInStep, GROUP_UNCLEAR), ...unitLabelsNote(left.unitLabelsLeftInStep, UNIT_UNCLEAR), ...nestedNote(left.repeatsDrawnOutInStep), ...titleCutNote(titleCut(name))];
  return { text, unknown, ...(notes.length ? { notes } : {}) };
}

/** Scales a bond-length-1 scene to a format's bond length (and flips y for y-down formats). */
function scaled(scene: FScene, bond: number, yDown = false): FScene {
  const s = (y: number) => (yDown ? -y : y) * bond;
  return {
    ...scene,
    mols: scene.mols.map((m) => ({ ...m, atoms: m.atoms.map((a) => ({ ...a, x: a.x * bond, y: s(a.y) })) })),
    arrows: scene.arrows.map((r) => ({ ...r, x1: r.x1 * bond, y1: s(r.y1), x2: r.x2 * bond, y2: s(r.y2) })),
    pluses: scene.pluses.map((p) => ({ x: p.x * bond, y: s(p.y) })),
    texts: scene.texts.map((t) => ({ ...t, x: t.x * bond, y: s(t.y) })),
  };
}

const att = (v: string | number, instead?: string) => xmlChars(String(v), instead).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** A label as an attribute: a character XML has no place for becomes U+FFFD, as leaving it out of "D\u0001" would make the label deuterium. */
// (and the space a vertical tab became at the end of "T\u000B", which a reader takes off, leaving tritium)
const attLabel = (v: string) => att(/^\s*[DT]\s*$/.test(v) && v.length > 1 ? v.replace(/\s/g, '\ufffd') : v, '\ufffd');

/** A molecule's N-oxides, sulfoxides and phosphine oxides drawn R3N→O as R3N⁺–O⁻, for plain CML, which has no dative bond (oxideBond in model.ts, for a file's atoms). */
function chargedOxides(m: FMol): FMol {
  if (!m.bonds.some((b) => b.dative)) return m;
  const sums = bondSums(m.bonds), atoms = m.atoms.map((a) => ({ ...a }));
  const gives = new Map<number, number>(), takes = new Map<number, number>();
  for (const b of m.bonds) if (b.dative) { gives.set(b.a, (gives.get(b.a) ?? 0) + 1); takes.set(b.b, (takes.get(b.b) ?? 0) + 1); }
  const bonds = m.bonds.map((b) => {
    const from = m.atoms[b.a], to = m.atoms[b.b];
    if (!b.dative || !['O', 'S', 'Se'].includes(to.sym) || [from, to].some((a) => a.charge || a.rad) || sums.get(b.b) || to.hCount || takes.get(b.b) !== 1
      || gives.get(b.a)! > pairsToGive(elementNumber(from.sym) ?? 0, (sums.get(b.a) ?? 0) + (from.hCount ?? 0))) return b;
    atoms[b.a].charge = (atoms[b.a].charge ?? 0) + 1;
    atoms[b.b].charge = (atoms[b.b].charge ?? 0) - 1;
    return { ...b, dative: undefined };
  });
  return { ...m, atoms, bonds };
}

/** Whether a bond read from a CML file is a line near an atom only: a hydrogen, ionic or partial bond. */
const nearBond = (b: FBond): boolean => !!b.hbond || b.look === 'ionic' || b.order === PARTIAL;
/** Whether a bond is a line near an atom only in the CML written: a partial one. (A hydrogen bond is written as a single bond, so a reader counts its hydrogen on both atoms: the count holds it.) */
const writtenNear = (b: FBond): boolean => b.order === PARTIAL;
/** The atoms with a bond that is no line near an atom only (`near`). */
const bondedAtoms = (bonds: readonly FBond[], near: (b: FBond) => boolean): ReadonlySet<number> => new Set(bonds.flatMap((b) => (near(b) ? [] : [b.a, b.b])));
/** The hydrogens drawn as atoms on atom `i`; with `own`, without those bonded to another atom (bondedAtoms) that this one only has such a line to. */
function drawnHydrogens(m: Pick<FMol, 'atoms' | 'bonds'>, byAtom: ReadonlyMap<number, number[]>, i: number, own?: { near: (b: FBond) => boolean; bonded: ReadonlySet<number> }): number {
  return (byAtom.get(i) ?? []).filter((k) => {
    const b = m.bonds[k], h = b.a === i ? b.b : b.a;
    return m.atoms[h].sym === 'H' && !(own?.near(b) && own.bonded.has(h));
  }).length;
}

/**
 * CML-style molecule XML (MRV and CML both use it), atoms numbered from `first`; `used` is how
 * many atom and bond numbers it took. In a Marvin document an abbreviation (superatom S-group) is
 * written contracted, as Marvin writes one: an R atom in its place pointing at a child molecule
 * with role SuperatomSgroup, which holds the group's atoms and marks the one bonded to the rest
 * (sgroupRef, sgroupAttachmentPoint; ChemAxon's Marvin Documents format). Enhanced stereo is the
 * atom's mrvStereoGroup (abs, and1, or1). CML has no abbreviations, so there its atoms are written out.
 */
function cmlMoleculeXml(m: FMol, id: string, first: number, indent: string, mrv: boolean): { xml: string; used: number } {
  const aid = (i: number) => `a${first + i}`;
  let extra = m.atoms.length;
  // (each atom's bonds and bond orders worked out once, not by going through every bond per atom or group)
  const byAtom = bondsByAtom(m.bonds);
  const sums = bondSums(m.bonds);
  const ownH = { near: writtenNear, bonded: bondedAtoms(m.bonds, writtenNear) };
  const bondsOf = (i: number) => (byAtom.get(i) ?? []).map((k) => m.bonds[k]);
  // the abbreviations Marvin can show contracted: bonded to the rest at one atom at most
  const groups = mrv ? (m.sup ?? []).filter((g) => {
    const inG = new Set(g.atoms);
    const crossing = bondsAt(m.bonds, byAtom, inG).filter((b) => inG.has(b.a) !== inG.has(b.b));
    if (crossing.length > 1) return false;
    return !crossing.length || (inG.has(crossing[0].a) ? crossing[0].a : crossing[0].b) === g.atoms[0];
  }) : [];
  const groupOf = new Map<number, number>();
  groups.forEach((g, k) => { for (const i of g.atoms) groupOf.set(i, k); });
  const rAtom = groups.map(() => aid(extra++));
  const atomXml = (a: FAtom, i: number, ind: string, attach = '') => {
    const z = a.label ? undefined : elementNumber(a.sym);
    const r = numberedRGroup(a.sym);
    // (a "*" atom as Marvin's own "*", which RDKit's Marvin reader takes too: as R it would come back as an R)
    const el = z !== undefined ? a.sym : r || a.sym === 'R' ? 'R' : mrv ? (a.sym === '*' ? '*' : 'R') : 'Du';
    // (a label kept as an alias: Marvin's mrvAlias; in CML the atom's label)
    const label = z === undefined && !r && a.sym !== 'R' && a.sym !== '*' && !mrv ? `<label value="${attLabel(a.sym)}"/>` : '';
    // enhanced stereo as ChemAxon's mrvStereoGroup (abs, and1, or2), in plain CML too: CML has no mark of its own
    const enh = a.enh ? (a.enh.type === 'abs' ? 'abs' : `${a.enh.type}${a.enh.group ?? 1}`) : '';
    // CML's hydrogenCount (plain CML; Marvin works its own out): the hydrogens on an element, drawn ones included
    // (left out next to an aromatic bond, where the count depends on the ring: pyrrole's NH)
    const aromatic = bondsOf(i).some((b) => b.order === 1.5);
    // (on an element with no hydrogen rule here, lead or aluminum, only a count the drawing states,
    // PbH3 or a bare bonded Pb, as the molfile's valence says it; review of the #1300 fix)
    const hc = !mrv && z !== undefined && z !== 1 && (hasImplicitH(z) ? a.hCount !== undefined || !aromatic : a.hCount !== undefined)
      ? (a.hCount ?? implicitHydrogens(z, sums.get(i) ?? 0, a.charge ?? 0, a.rad === 2 ? 1 : a.rad ? 2 : 0))
        // (a drawn one bonded to another atom and only near this one, on a hydrogen or partial bond, is that atom's)
        + drawnHydrogens(m, byAtom, i, ownH)
      : undefined;
    const more = [
      a.charge ? ` formalCharge="${a.charge}"` : '',
      hc !== undefined ? ` hydrogenCount="${hc}"` : '',
      a.iso ? ` isotope${mrv ? '' : 'Number'}="${a.iso}"` : '',
      a.rad ? ` ${mrv ? 'radical' : 'spinMultiplicity'}="${mrv ? (a.rad === 2 ? 'monovalent' : a.rad === 1 ? 'divalent1' : 'divalent3') : a.rad === 2 ? 2 : a.rad === 1 ? 1 : 3}"` : '',
      // (CML's spinMultiplicity 1 is also every ordinary atom's, so a reader takes it as a singlet only
      // on a carbene carbon; Marvin's radical="divalent1" beside it says so for any atom, for this
      // program's reader and Marvin's)
      a.rad === 1 && !mrv ? ' radical="divalent1"' : '',
      r ? ` rgroupRef="${r[1]}"` : '',
      a.map && mrv ? ` mrvMap="${a.map}"` : '',
      // (hydrogens the drawing states, as Marvin's mrvValence: the atom's whole valence; in plain CML only beside a carbon's charge, where the
      // drawing's label tells a metal ligand's own charge from one beside it: ownChargesShown)
      (mrv || (z === 6 && a.charge)) && a.hCount !== undefined && z !== undefined ? ` mrvValence="${a.hCount + Math.round(sums.get(i) ?? 0)}"` : '',
      z === undefined && !r && a.sym !== 'R' && a.sym !== '*' && mrv ? ` mrvAlias="${attLabel(a.sym)}"` : '',
      enh ? ` mrvStereoGroup="${enh}"` : '',
      attach,
    ].join('');
    return `${ind}<atom id="${aid(i)}" elementType="${el}"${more} x2="${fx(a.x)}" y2="${fx(a.y)}"${label ? `>${label}</atom>` : '/>'}`;
  };
  const bondXml = (b: FBond, i: number, ind: string, from: string, to: string) => {
    const order = b.order === 1.5 ? 'A' : b.order === 2 ? '2' : b.order === 3 ? '3' : b.order === PARTIAL ? 'partial01' : '1';
    const conv = b.dative && mrv ? ' convention="cxn:coord"' : '';
    const st = b.stereo === 'wedge' ? 'W' : b.stereo === 'hash' ? 'H' : '';
    const open = `${ind}<bond id="b${first + i}" atomRefs2="${from} ${to}"${conv ? conv : ` order="${order}"`}`;
    // (a wavy bond as Marvin writes it, the molfile's bond stereo 4 "either", which the reader
    // here takes in both formats; review F548)
    if (b.stereo === 'wavy' && b.order === 1) return `${open}><bondStereo convention="MDL" conventionValue="4"/></bond>`;
    // (a crossed double bond, the molfile's "either" double bond (V2000 stereo 3), as Marvin writes it
    // (RDKit's Marvin reader and writer: MDL conventionValue 3); one in a ring of up to seven atoms
    // is cis and written plain, as in ctabOf; coordinators #1078)
    if (b.stereo === 'wavy' && b.order === 2 && !inSmallRing(m, i, byAtom)) return `${open}><bondStereo convention="MDL" conventionValue="3"/></bond>`;
    return st ? `${open}><bondStereo>${st}</bondStereo></bond>` : `${open}/>`;
  };
  const lines = [`${indent}<molecule ${mrv ? 'molID' : 'id'}="${id}"${m.name && !mrv ? ` title="${att(m.name)}"` : ''}>`, `${indent}  <atomArray>`];
  m.atoms.forEach((a, i) => { if (!groupOf.has(i)) lines.push(atomXml(a, i, `${indent}    `)); });
  groups.forEach((g, k) => {
    const h = m.atoms[g.atoms[0]];
    lines.push(`${indent}    <atom id="${rAtom[k]}" elementType="R" sgroupRef="sg${first}_${k + 1}" x2="${fx(h.x)}" y2="${fx(h.y)}"/>`);
  });
  lines.push(`${indent}  </atomArray>`);
  // a bond into a contracted group goes to its R atom
  const ref = (i: number) => (groupOf.has(i) ? rAtom[groupOf.get(i)!] : aid(i));
  const outer = m.bonds.map((b, i) => [b, i] as const).filter(([b]) => !(groupOf.has(b.a) && groupOf.get(b.a) === groupOf.get(b.b)));
  if (outer.length) {
    lines.push(`${indent}  <bondArray>`);
    for (const [b, i] of outer) lines.push(bondXml(b, i, `${indent}    `, ref(b.a), ref(b.b)));
    lines.push(`${indent}  </bondArray>`);
  }
  groups.forEach((g, k) => {
    const inG = new Set(g.atoms);
    const near = bondIndicesAt(byAtom, inG);
    const bonded = near.some((j) => inG.has(m.bonds[j].a) !== inG.has(m.bonds[j].b));
    lines.push(`${indent}  <molecule molID="${id}_${k + 1}" id="sg${first}_${k + 1}" role="SuperatomSgroup" title="${attLabel(g.label)}">`, `${indent}    <atomArray>`);
    g.atoms.forEach((i, j) => lines.push(atomXml(m.atoms[i], i, `${indent}      `, j === 0 && bonded ? ' sgroupAttachmentPoint="1"' : '')));
    lines.push(`${indent}    </atomArray>`);
    const inner = near.map((i) => [m.bonds[i], i] as const).filter(([b]) => inG.has(b.a) && inG.has(b.b));
    if (inner.length) lines.push(`${indent}    <bondArray>`, ...inner.map(([b, i]) => bondXml(b, i, `${indent}      `, aid(b.a), aid(b.b))), `${indent}    </bondArray>`);
    lines.push(`${indent}  </molecule>`);
  });
  // (the repeat groups not drawn out, by the drawn unit's atoms, a contracted group by its R atom:
  // a polymer's repeat unit with its label, or a multiple group with its count; ChemAxon's Marvin
  // Documents format, SruSgroup and MultipleSgroup)
  if (mrv) (m.units ?? []).forEach((u, k) => {
    const n = groups.length + k + 1;
    lines.push(`${indent}  <molecule molID="${id}_${n}" id="sg${first}_${n}" role="${u.multiple ? 'MultipleSgroup' : 'SruSgroup'}" atomRefs="${[...new Set(u.atoms.map(ref))].join(' ')}" title="${att(u.label)}"${u.multiple ? '' : ' connect="ht"'}/>`);
  });
  lines.push(`${indent}</molecule>`);
  return { xml: lines.join('\n'), used: Math.max(extra, m.bonds.length) };
}

/** A drawing as a Marvin document (MRV). */
export function writeMrvFile(doc: Doc): WrittenChem {
  const got = docToScene(doc, { repeatUnits: 'mrv' });
  const scene = scaled(got.scene, 1.54);
  let next = 1, mid = 1;
  const molXml = (m: FMol, ind: string) => { const s = cmlMoleculeXml(absMarked(m), `m${mid++}`, next, ind, true); next += s.used; return s.xml; };
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', '<cml xmlns="http://www.chemaxon.com" version="ChemAxon file format v20.20.0, generated by Chemweave">', '<MDocument>'];
  const inStep = scene.mols.filter((m) => m.role);
  const rest = scene.mols.filter((m) => !m.role);
  const stepArrow = got.step && got.stepArrow !== undefined ? scene.arrows[got.stepArrow] : undefined;
  if (inStep.length && stepArrow) {
    out.push('  <MChemicalStruct>', '    <reaction>');
    for (const [list, role] of [['reactantList', 'reactant'], ['agentList', 'agent'], ['productList', 'product']] as const) {
      const ms = inStep.filter((m) => m.role === role);
      if (!ms.length) { out.push(`      <${list}/>`); continue; }
      out.push(`      <${list}>`, ...ms.map((m) => molXml(m, '        ')), `      </${list}>`);
    }
    out.push(`      <arrow type="${stepArrow.kind === 'retro' ? 'RETROSYNTHETIC' : stepArrow.kind === 'equilibrium' ? 'EQUILIBRIUM' : stepArrow.kind === 'resonance' ? 'RESONANCE' : 'DEFAULT'}" x1="${fx(stepArrow.x1)}" y1="${fx(stepArrow.y1)}" x2="${fx(stepArrow.x2)}" y2="${fx(stepArrow.y2)}"/>`);
    out.push('    </reaction>', '  </MChemicalStruct>');
  } else rest.unshift(...inStep);
  for (const m of rest) out.push('  <MChemicalStruct>', molXml(m, '    '), '  </MChemicalStruct>');
  let oid = 1;
  // (an arrow outside the reaction is a plain graphic line with a head in MRV, which has no kind:
  // a retrosynthetic, equilibrium or resonance arrow there opens again as a reaction arrow, so it is said)
  const plainKinds = scene.arrows.filter((r) => r !== stepArrow && r.kind !== 'synthesis').length;
  for (const r of scene.arrows) {
    if (r === stepArrow) continue;
    out.push(`  <MPolyline id="o${oid++}" headLength="0.8" headWidth="0.5"><MPoint x="${fx(r.x1)}" y="${fx(r.y1)}"/><MPoint x="${fx(r.x2)}" y="${fx(r.y2)}"/></MPolyline>`);
  }
  for (const p of scene.pluses) out.push(`  <MReactionSign id="o${oid++}" toptions="NOROT" fontScale="14.0" halign="CENTER" valign="CENTER" autoSize="true"><Field name="text">+</Field><MPoint x="${fx(p.x - 0.3)}" y="${fx(p.y + 0.3)}"/><MPoint x="${fx(p.x + 0.3)}" y="${fx(p.y + 0.3)}"/><MPoint x="${fx(p.x + 0.3)}" y="${fx(p.y - 0.3)}"/><MPoint x="${fx(p.x - 0.3)}" y="${fx(p.y - 0.3)}"/></MReactionSign>`);
  for (const t of scene.texts) {
    const lines = t.text.split('\n');
    const w = maxOf(lines.map((l) => l.length)) * 0.3 + 0.2, h = lines.length * 0.5 + 0.1;
    out.push(`  <MTextBox id="o${oid++}" fontScale="10.0" halign="CENTER" valign="TOP" autoSize="true"><Field name="text"><![CDATA[${xmlChars(t.text).replace(/]]>/g, ']]]]><![CDATA[>')}]]></Field><MPoint x="${fx(t.x - w / 2)}" y="${fx(t.y + h / 2)}"/><MPoint x="${fx(t.x + w / 2)}" y="${fx(t.y + h / 2)}"/><MPoint x="${fx(t.x + w / 2)}" y="${fx(t.y - h / 2)}"/><MPoint x="${fx(t.x - w / 2)}" y="${fx(t.y - h / 2)}"/></MTextBox>`);
  }
  out.push('</MDocument>', '</cml>');
  const notes = [...hiddenTextNote(got.hiddenText), ...bondNotes(scene.mols, true), ...multicentreNote(got.multicentreLeft), ...quadrupleNote(got.quadrupleLeft), ...ionicPartialNote(got), ...unsaidNote(got.wedgesUnsaid), ...numberedLeftNote(got.numberedLeft, 'a Marvin file holds a count only on a group joined by two bonds or none'), ...nestedNote(got.repeatsDrawnOut), ...unitLabelsNote(got.unitLabelsLeft - got.unitLabelsUnclear, 'a Marvin file holds one only with a label of up to 40 characters'), ...unitLabelsNote(got.unitLabelsUnclear, UNIT_UNCLEAR),
    ...(plainKinds ? [`${plainKinds} retrosynthetic, equilibrium or resonance arrow${plainKinds === 1 ? ' is' : 's are'} saved as ${plainKinds === 1 ? 'a plain arrow' : 'plain arrows'}: a Marvin document keeps the kind only for the reaction's own arrow`] : []), ...plainArrowNote(got.arrowsPlain)];
  return { text: out.join('\n') + '\n', unknown: got.unknown, ...(notes.length ? { notes } : {}) };
}

/**
 * A drawing as a CML file. Atom-atom map numbers in the reaction are written as CML's reaction
 * map (cmlReact: a map of links from each reactant atom to the product atom with its number);
 * map numbers outside the reaction, or with no partner, have no place in CML and are said.
 */
export function writeCmlFile(doc: Doc): WrittenChem {
  const got = docToScene(doc, { partials: true });
  const scene = scaled(got.scene, 1.54);
  let next = 1, mid = 1;
  const firsts = new Map<FMol, number>();
  const molXml = (m: FMol, ind: string) => { firsts.set(m, next); const s = cmlMoleculeXml(chargedOxides(absMarked(m)), `m${mid++}`, next, ind, false); next += s.used; return s.xml; };
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', '<cml xmlns="http://www.xml-cml.org/schema">'];
  const inStep = scene.mols.filter((m) => m.role);
  let linked = 0;
  if (got.step && inStep.length) {
    out.push('  <reaction id="r1">');
    for (const [list, item, role] of [['reactantList', 'reactant', 'reactant'], ['spectatorList', 'spectator', 'agent'], ['productList', 'product', 'product']] as const) {
      const ms = inStep.filter((m) => m.role === role);
      if (!ms.length) continue;
      out.push(`    <${list}>`, ...ms.map((m) => `      <${item}>\n${molXml(m, '        ')}\n      </${item}>`), `    </${list}>`);
    }
    const ids = (role: FRole) => {
      const at = new Map<number, string>();
      for (const m of inStep.filter((q) => q.role === role)) m.atoms.forEach((a, i) => { if (a.map && !at.has(a.map)) at.set(a.map, `a${firsts.get(m)! + i}`); });
      return at;
    };
    const from = ids('reactant'), to = ids('product');
    const pairs = [...from].filter(([n]) => to.has(n)).sort(([p], [q]) => p - q);
    if (pairs.length) {
      out.push('    <map fromType="atom" toType="atom" fromContext="reactant" toContext="product">', ...pairs.map(([n, a]) => `      <link id="map${n}" from="${a}" to="${to.get(n)}"/>`), '    </map>');
      linked = pairs.length * 2;
    }
    out.push('  </reaction>');
  }
  for (const m of scene.mols.filter((q) => !q.role || !got.step)) out.push(molXml(m, '  '));
  out.push('</cml>');
  const maps = scene.mols.reduce((t, m) => t + m.atoms.filter((a) => a.map).length, 0);
  // (a CML file holds an arrow only as the reaction itself: its kind, and any other arrow, are said)
  const inReaction = got.step && inStep.length && got.stepArrow !== undefined ? 1 : 0;
  const equilibrium = inReaction && scene.arrows[got.stepArrow!]?.kind === 'equilibrium' ? 1 : 0;
  // (nor has it a + sign: those between the reaction's own species are said by its lists, any other is left out)
  const count = (role: FRole) => inStep.filter((m) => m.role === role).length;
  const said = inReaction ? Math.max(0, count('reactant') - 1) + Math.max(0, count('product') - 1) : 0;
  return { text: out.join('\n') + '\n', unknown: got.unknown, notes: [...equilibriumNote(equilibrium), ...plainArrowNote(inReaction ? got.arrowsPlainInStep : 0), ...plusLeftNote(scene.pluses.length - said), ...arrowsLeftNote(scene.arrows.length - inReaction), ...(maps > linked ? ['atom-atom map numbers outside the reaction, or with no partner on the other side, left out (CML keeps a map only as a link from a starting material atom to a product atom)'] : []), ...bondNotes(scene.mols, false), ...multicentreNote(got.multicentreLeft), ...quadrupleNote(got.quadrupleLeft), ...ionicPartialNote(got), ...unsaidNote(got.wedgesUnsaid), ...numberedLeftNote(got.numberedLeft), ...unitLabelsNote(got.unitLabelsLeft, 'this file keeps no brackets')] };
}

/**
 * A drawing as a Ketcher KET file (the JSON schema in EPAM's Ketcher): R1 as an rg-label atom,
 * other labels as aliases, abbreviations as SUP S-groups over their atoms, repeat groups not drawn
 * out as MUL (a count) or SRU (a polymer's n) ones, enhanced stereo as the atom's stereoLabel (abs, &1, or1), dative and hydrogen bonds as types 9 and 10.
 */
export function writeKetFile(doc: Doc): WrittenChem {
  const got = docToScene(doc, { repeatUnits: 'ket' });
  const scene = got.scene;
  const out: Record<string, unknown> = {};
  const nodes: Record<string, unknown>[] = [];
  // (numbered R groups saved as labels: a KET R group has no place for a charge, isotope, radical, map number or stereo group)
  let rLabels = 0;
  scene.mols.map(absMarked).forEach((m, i) => {
    const key = `mol${i}`;
    nodes.push({ $ref: key });
    const sums = bondSums(m.bonds);
    const byAtom = bondsByAtom(m.bonds);
    out[key] = {
      type: 'molecule',
      atoms: m.atoms.map((a, i) => {
        const z = a.label ? undefined : elementNumber(a.sym);
        const r = numberedRGroup(a.sym);
        if (r && !a.charge && !a.iso && !a.rad && !a.map && !a.enh) return { type: 'rg-label', location: [+fx(a.x), +fx(a.y), 0], $refs: [`rg-${r[1]}`] };
        if (r) rLabels++;
        return {
          label: z !== undefined ? a.sym : 'C', location: [+fx(a.x), +fx(a.y), 0],
          ...(z === undefined ? { alias: a.sym } : {}),
          ...(a.charge ? { charge: a.charge } : {}), ...(a.iso ? { isotope: a.iso } : {}), ...(a.rad ? { radical: a.rad } : {}), ...(a.map ? { mapping: a.map } : {}),
          // (hydrogens the drawing states, as Ketcher's explicitValence: the atom's whole valence, 0 for none; -1 would be "not set")
          ...(a.hCount !== undefined && z !== undefined ? { explicitValence: a.hCount + Math.round(sums.get(i) ?? 0) } : {}),
          ...(a.enh ? { stereoLabel: a.enh.type === 'abs' ? 'abs' : `${a.enh.type === 'and' ? '&' : 'or'}${a.enh.group ?? 1}` } : {}),
        };
      }),
      bonds: m.bonds.map((b, k) => ({ type: b.dative ? 9 : b.hbond ? 10 : b.order === 1.5 ? 4 : b.order === 0.5 ? 1 : b.order, atoms: [b.a, b.b],
        // (a crossed double bond in a ring of up to seven atoms is cis: written plain, as in ctabOf)
        ...(b.stereo && !(b.stereo === 'wavy' && b.order === 2 && inSmallRing(m, k, byAtom)) ? { stereo: b.stereo === 'wedge' ? 1 : b.stereo === 'hash' ? 6 : b.order === 2 ? 3 : 4 } : {}) })),
      ...(m.sup?.length || m.units?.length ? { sgroups: [
        ...(m.sup ?? []).map((g) => ({ type: 'SUP', atoms: g.atoms, name: g.label })),
        ...(m.units ?? []).map((u) => (u.multiple ? { type: 'MUL', atoms: u.atoms, mul: Number(u.label) } : { type: 'SRU', atoms: u.atoms, subscript: u.label, connectivity: 'HT' })),
      ] } : {}),
    };
  });
  for (const r of scene.arrows) {
    const mode = r.kind === 'retro' ? 'retrosynthetic' : r.kind === 'equilibrium' ? 'equilibrium-filled-half-bow' : r.kind === 'resonance' ? 'both-ends-filled-triangle' : 'open-angle';
    nodes.push({ type: 'arrow', data: { mode, pos: [{ x: +fx(r.x1), y: +fx(r.y1), z: 0 }, { x: +fx(r.x2), y: +fx(r.y2), z: 0 }] } });
  }
  for (const p of scene.pluses) nodes.push({ type: 'plus', location: [+fx(p.x), +fx(p.y), 0] });
  for (const t of scene.texts) {
    const content = JSON.stringify({ blocks: t.text.split('\n').map((line, i) => ({ key: `b${i}`, text: line, type: 'unstyled', depth: 0, inlineStyleRanges: [], entityRanges: [], data: {} })), entityMap: {} });
    const lines = t.text.split('\n');
    const w = maxOf(lines.map((l) => l.length)) * 0.25, h = lines.length * 0.4;
    const x1 = +fx(t.x - w / 2), y1 = +fx(t.y + h / 2), x2 = +fx(t.x + w / 2), y2 = +fx(t.y - h / 2);
    nodes.push({ type: 'text', data: { content, position: { x: x1, y: y1, z: 0 }, pos: [{ x: x1, y: y1, z: 0 }, { x: x1, y: y2, z: 0 }, { x: x2, y: y2, z: 0 }, { x: x2, y: y1, z: 0 }] } });
  }
  const notes = [...hiddenTextNote(got.hiddenText), ...multicentreNote(got.multicentreLeft), ...quadrupleNote(got.quadrupleLeft), ...ionicPartialNote(got), ...unsaidNote(got.wedgesUnsaid), ...numberedLeftNote(got.numberedLeft, `a Ketcher file holds only a count up to ${KET_MAX_COUNT}, on a group joined by two bonds or none`), ...nestedNote(got.repeatsDrawnOut), ...unitLabelsNote(got.unitLabelsLeft - got.unitLabelsUnclear, 'a Ketcher file holds only one letter for it'), ...unitLabelsNote(got.unitLabelsUnclear, UNIT_UNCLEAR), ...plainArrowNote(got.arrowsPlain)];
  if (rLabels) notes.push(`${rLabels === 1 ? 'A numbered R group (R1) with a charge, isotope, radical, map number or stereo group was' : `${rLabels} numbered R groups (R1) with a charge, isotope, radical, map number or stereo group were`} saved as ${rLabels === 1 ? 'a label' : 'labels'}, since a Ketcher R group has no place for these: Ketcher shows ${rLabels === 1 ? 'it' : 'them'} as ${rLabels === 1 ? 'an abbreviation' : 'abbreviations'}.`);
  return { text: JSON.stringify({ root: { nodes }, ...out }, null, 2) + '\n', unknown: got.unknown, ...(notes.length ? { notes } : {}) };
}

/** A label that spells an element's symbol and isn't one: Ar is aryl here, not argon. */
const spellsElement = (a: FAtom): boolean => !!a.label && elementNumber(a.sym) !== undefined;

/**
 * A drawing as ChemDoodle JSON. Text isn't part of the format, so it is left out, and so are
 * atom-atom map numbers and enhanced stereo groups (said in `notes`); abbreviations are written out as their atoms.
 */
export function writeChemDoodleJson(doc: Doc): WrittenChem & { leftOut: number } {
  const got = docToScene(doc);
  const scene = scaled(got.scene, 20, true);
  const j = {
    m: scene.mols.map((m) => {
      // (the bonds by atom, worked out once for the structure and only when a crossed double bond asks)
      let byAtom: Map<number, number[]> | null = null;
      const ringIndex = (x: FMol) => (byAtom ??= bondsByAtom(x.bonds));
      return {
      // (h: hydrogens the drawing states, ChemDoodle's implicit hydrogen count override)
      a: m.atoms.map((a) => ({ x: +fx(a.x, 3), y: +fx(a.y, 3), ...(a.sym !== 'C' ? { l: a.sym } : {}), ...(spellsElement(a) ? { chemweaveLabel: true } : {}), ...(a.charge ? { c: a.charge } : {}), ...(a.iso ? { m: a.iso } : {}), ...(a.rad === 2 ? { r: 1 } : a.rad ? { r: 2 } : {}), ...(a.hCount !== undefined ? { h: a.hCount } : {}) })),
      // (a crossed double bond in a ring of up to seven atoms is cis: written plain, as in ctabOf)
      b: m.bonds.map((b, k) => ({ b: b.a, e: b.b, ...(b.dative ? { o: 0 } : b.order !== 1 ? { o: b.order } : {}), ...(b.stereo && !(b.stereo === 'wavy' && b.order === 2 && inSmallRing(m, k, ringIndex(m))) ? { s: b.stereo === 'wedge' ? 'protruding' : b.stereo === 'hash' ? 'recessed' : 'ambiguous' } : {}) })),
      };
    }),
    ...(scene.arrows.length ? { s: scene.arrows.map((r) => ({ t: 'Line', x1: +fx(r.x1, 3), y1: +fx(r.y1, 3), x2: +fx(r.x2, 3), y2: +fx(r.y2, 3), a: r.kind === 'retro' ? 'retrosynthetic' : r.kind === 'equilibrium' ? 'equilibrium' : r.kind === 'resonance' ? 'resonance' : 'synthetic' })) } : {}),
  };
  const maps = scene.mols.some((m) => m.atoms.some((a) => a.map));
  // (r counts radical electrons, 1 or 2, as the reader here takes it: a singlet's two read back as
  // a triplet's, so that is said; review F550)
  const singlet = scene.mols.some((m) => m.atoms.some((a) => a.rad === 1));
  // (enhanced stereo, abs, &n and orn: the format has no place for it, so the drawn wedges are all that goes; said so)
  const enh = scene.mols.some((m) => m.atoms.some((a) => a.enh));
  // (an Abs flag says so too, whatever stereo groups other structures have)
  const abs = scene.mols.some(absFlag);
  const spelled = [...new Set(scene.mols.flatMap((m) => m.atoms.filter(spellsElement).map((a) => a.sym)))];
  return { text: JSON.stringify(j) + '\n', unknown: got.unknown, leftOut: scene.texts.length + scene.pluses.length, notes: [...(maps ? ['atom-atom map numbers left out (ChemDoodle JSON has no place for them)'] : []),
    ...(enh ? ['enhanced stereo groups (abs, and, or) left out (ChemDoodle JSON has no place for them; the wedges are kept)'] : []),
    ...(abs ? ['the Abs flag left out (ChemDoodle JSON has no place for it; the wedges are kept, and open again as wedges with no flag)'] : []),
    ...(spelled.length ? [`the label${spelled.length === 1 ? '' : 's'} ${spelled.join(', ')} written as text, which other programs may read as the element${spelled.length === 1 ? '' : 's'} (${spelled.length === 1 ? 'it opens' : 'they open'} here as ${spelled.length === 1 ? 'the label' : 'the labels'} again)`] : []),
    ...(singlet ? ['singlet radicals written as two radical electrons (ChemDoodle JSON has no singlet; they open again as triplets)'] : []), ...(scene.mols.some((m) => m.bonds.some((b) => b.hbond)) ? ['hydrogen bonds written as single bonds (ChemDoodle JSON has no hydrogen bond)'] : []),
    ...multicentreNote(got.multicentreLeft), ...quadrupleNote(got.quadrupleLeft), ...ionicPartialNote(got), ...unsaidNote(got.wedgesUnsaid), ...numberedLeftNote(got.numberedLeft), ...unitLabelsNote(got.unitLabelsLeft, 'this file keeps no brackets'), ...plainArrowNote(got.arrowsPlain)] };
}
