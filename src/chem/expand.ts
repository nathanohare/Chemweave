// Chemistry > Expand Label: an abbreviation (OMe, Boc, CO2Et, PPh3 on a metal) drawn out as
// the atoms and bonds it stands for, joined where the label was. Ligands on a metal use their
// template (so a chelate's donors both bond to the metal); anything else is laid out by the
// chemistry engine from SMILES and turned to lie along the bond the label hung from.

import { labelIsotopeAtom, labelMarksGoTo, typedAnion, withLabelCharge } from './label-own-marks';
import { labelCharge, netCharge } from '../label-charge';
import type { Doc, Atom, Bond, BondDisplay } from '../model';
import { isMetalAtom, isOxideBond, joinValence, labelChargeOnRing, otherIsMetal, outsideValence } from '../model';
import { Vec, dist, angleOf, DEG } from '../geom';
import { SYMBOLS, bracketedComplex, elementNumber, hasImplicitH, implicitHydrogens, isMetal, metalAfterRing, lowestValence, maxValence, negativeChargeSite, negativeChargeSites, oniumSite, v2000LineMass, valenceOfBonds } from './elements';
import { NICKNAMES, atomLabelGraph, chargedDiatomic, isGenericLabel, labelAtomAt, readingBonds, diatomicOrder, labelGraph, labelJoinAt, labelOverValent, laterAtom, nameStandsForGroup, parseSmiles, readAsWritten, unreadIon, type MiniGraph } from './labels';
import { chiralMark, doubleBondMarks } from './smiles-stereo';
import { templateById, atomPlacements, donorPlacements, crowdingOf, placeTemplate, freePlacement, type Template, type TemplateAtom, type TemplateBond, type TemplateShape, type TemplateHapto, type TemplateVariable } from './templates';
import { ligandByAbbr } from './ligands';
import { LIGAND_TEMPLATE, givesLonePair, ligandBonding, moreDonors, sameDonorAtoms } from './ligand-bonding';
import { labelSaysCharge } from './electrons';
import { haptoBonds } from './hapto';
import { LONE_PAIR, drawnComplex, givenPairs, ionOnMetal, labelGivesPair, labelOnMetal } from './given-pairs';
import { labelBridge } from './diatomic-bridge';
import { laterJoinValence, metalEnds } from './later-joins';
import { joinGroupOf, nameInPlaceOf } from './take-place';
import { extraMarks, groupSide, shownValence, sideBonds } from './molfile';
import { contactBond, onContactsOnly, wedgeEnd } from './stereo';
import { arrowStart, unsaidWedges } from './label-sides';
import { aloneGraph, contactAtom, ionAsLabel, isLoneCompound, readSpecies, takesContact } from './species';
import { labelWithoutCharge, radicalElectrons } from './hydrogen-count';
import { joinV3000, v2000Lines } from './engine-guard';

/** The metal a label hangs from, when its only bond is to one. */
function metalOf(doc: Doc, a: Atom): Atom | null {
  const bonds = doc.adj.get(a.id) ?? [];
  if (bonds.length !== 1) return null;
  const b = doc.bonds.get(bonds[0])!;
  const m = doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1);
  return m && isMetalAtom(m) ? m : null;
}

/** The template a ligand label on a metal expands to, if there is one. */
export function ligandTemplateFor(doc: Doc, a: Atom): string | null {
  // (a contracted label over a group that isn't the one its name stands for expands to its own group)
  return a.label && metalOf(doc, a) && nameStandsForGroup(a) ? LIGAND_TEMPLATE[a.label] ?? ligandByAbbr(a.label)?.tpl ?? null : null;
}

/**
 * A ligand's template without its metal: the free ligand drawn the way it is drawn on a metal
 * (BINAP with its PPh2 groups side by side on the left). Null for π-ligands (Cp, COD), whose
 * drawings are views onto a metal, and for small one-donor ligands (CO, OAc).
 */
export function freeLigandTemplate(t: Template): Template | null {
  if (!t.onMetal || t.hapto?.some(([m]) => m === t.attach)) return null;
  const idx = new Map<number, number>();
  const atoms: TemplateAtom[] = [];
  t.atoms.forEach((x, i) => { if (i !== t.attach) { idx.set(i, atoms.length); atoms.push(x); } });
  // (a small one-donor ligand, CO or OAc, is drawn from its SMILES like any other label)
  const donors = t.bonds.filter(([i, j]) => i === t.attach || j === t.attach).length;
  if (atoms.length < (donors >= 2 ? 2 : 6) || atoms.some((x) => x[4] === 'M')) return null;
  const bonds: TemplateBond[] = t.bonds.filter(([i, j]) => i !== t.attach && j !== t.attach).map(([i, j, o, d]) => (d ? [idx.get(i)!, idx.get(j)!, o, d] : [idx.get(i)!, idx.get(j)!, o]));
  // the middle of the ligand at (0, 0), where the label was
  const cx = atoms.reduce((s, x) => s + x[0], 0) / atoms.length, cy = atoms.reduce((s, x) => s + x[1], 0) / atoms.length;
  const donor = t.bonds.find(([i, j]) => i === t.attach || j === t.attach);
  return {
    id: `${t.id}-free`, name: t.name, group: t.group,
    atoms: atoms.map(([x, y, ...rest]) => [x - cx, y - cy, ...rest] as TemplateAtom),
    bonds,
    attach: donor ? idx.get(donor[0] === t.attach ? donor[1] : donor[0])! : 0,
    ...(t.z ? { z: t.z.filter((_, i) => i !== t.attach) } : {}),
    // the ligand's own η-bonds (dppf's iron to its rings)
    ...(t.hapto?.length ? { hapto: t.hapto.map(([m, ring, d]) => (d ? [idx.get(m)!, ring.map((i) => idx.get(i)!), d] : [idx.get(m)!, ring.map((i) => idx.get(i)!)]) as TemplateHapto) } : {}),
    // and its variable attachments (a group on any atom of a ring), those not on the metal
    ...(t.variable?.some(([g, on, ring]) => ![g, ...on, ...ring].includes(t.attach)) ? { variable: t.variable.filter(([g, on, ring]) => ![g, ...on, ...ring].includes(t.attach)).map(([g, on, ring, ...rest]): TemplateVariable => [idx.get(g)!, on.map((i) => idx.get(i)!), ring.map((i) => idx.get(i)!), ...rest]) } : {}),
    ...(t.circle ? { circle: t.circle.filter((r) => !r.includes(t.attach)).map((r) => r.map((i) => idx.get(i)!)) } : {}),
    ...(t.shapes ? { shapes: t.shapes.map(([k, x1, y1, x2, y2]) => [k, x1 - cx, y1 - cy, x2 - cx, y2 - cy] as TemplateShape) } : {}),
    ...(t.upright ? { upright: true } : {}),
  };
}

/**
 * The library's ligands drawn out in full (every phenyl on its P), the same way round as their
 * usual drawings: for Expand Label Fully, loaded the first time it is used. A ligand with a metal
 * of its own (dppf) or on a metal by a π-bond has none, and is drawn out label by label.
 */
let FULL: Map<string, Template> | null = null;

export async function loadFullLigands(): Promise<void> {
  if (FULL) return;
  const data = (await import('./ligand-library-full.json')).default as unknown as Template[];
  FULL = new Map(data.map((t) => [t.id.replace(/-full$/, ''), t]));
}

/** A template, or (with `full`, once loaded) its drawing in full when there is one. */
const drawingOf = (id: string, full: boolean): Template | undefined => (full ? FULL?.get(id) : undefined) ?? templateById(id);

/** The free ligand a label standing on its own (BINAP, dppf, salen) expands to, if it is one. */
export function freeLigandFor(label: string | null, full = false): Template | null {
  if (!label) return null;
  const id = LIGAND_TEMPLATE[label] ?? ligandByAbbr(label)?.tpl;
  const t = id ? drawingOf(id, full) : undefined;
  return t ? freeLigandTemplate(t) : null;
}

/** Put a free ligand's drawing with its middle at a point. Returns the new atoms. Call inside an edit. */
export function placeFreeLigand(doc: Doc, t: Template, at: Vec, scale = 1, color?: string): number[] {
  const ids = placeTemplate(doc, t, freePlacement(at, doc.style.bondLength * scale), { noMerge: true, scale });
  if (color) for (const id of ids) doc.updateAtom(id, { color });
  return ids;
}

/** N2 on one bond with a +, from the charge tool or typed: a diazonium (atomLabelGraph). */
const isChargedN2 = (a: Atom, ext: number): boolean => ext === 1 && !a.group && (a.charge === 1 ? a.label?.trim() === 'N2' : !a.charge && a.label?.trim() === 'N2+');

/** The bonds of an ammonium's N and an oxonium's O, one more than without its charge (IUPAC Blue Book 2013, P-73.1.1.1). */
const ONIUM: Partial<Record<number, number>> = { 7: 4, 8: 3 };

/**
 * A label's atoms on one bond (or, `ext` 0, on their own) with the + beside it on its first one, an N or O that has no room for its groups without
 * it, or on a later N, P, O or S that has none, CH2NMe3's (oniumSite); null for any other.
 */
function oniumGraph(label: string, g: MiniGraph | null, ext = 1): MiniGraph | null {
  const head = g?.atoms[0];
  if (!g || !head || (head.charge && (ext || netCharge(g))) || g.atoms.some((x) => x.dummy)) return null;
  const bonds = (head.hCount ?? 0) + valenceOfBonds([1, ...g.bonds.filter((b) => b.a === 0 || b.b === 0).map((b) => b.order)]);
  const used = g.atoms.map((_, k) => (k ? 0 : ext) + valenceOfBonds(g.bonds.filter((b) => b.a === k || b.b === k).map((b) => b.order)));
  // (an azide's or nitro's charges, which cancel, are not the +, N3CH2CH2NH3 with +)
  const later = isMetal(head.z) || netCharge(g) ? 0 : oniumSite(g.atoms, used, 0);
  const plus = later || (ext === 1 && bonds === ONIUM[head.z]) ? withLabelCharge(g, label, 1, ext) : null;
  return plus?.atoms[later].charge === 1 ? plus : null;
}

/** SMILES (the first atom where the label joins) for what a label stands for, or null. `bonds`: how many lines its valence `ext` is (labelGraph); `single`: whether its one bond is a single one that both atoms share. */
export function labelSmiles(a: Atom, ext: number, bonds?: number, single = true): string | null {
  if (!a.label) return null;
  if (a.group) return a.group;
  // (a nickname first, a group someone defined under a name that looks generic, Ar1 or PG, included;
  // Ar and Het are nicknames for a wildcard, any aryl or heteroaryl group, with nothing to draw out)
  const nick = NICKNAMES[a.label];
  if (nick !== '*') {
    // (a + beside an N or O with one bond more than it has room for without it, NMe3 or OEt2 on one bond, written in: no engine reads N(C)(C)C there)
    // (on a double bond a later atom's only, the P of CHPPh3 in CH2=CHPPh3)
    const lines = ext === 1 && !single ? 2 : ext;
    const onium = a.charge === 1 && ext < 2 ? oniumGraph(a.label, atomLabelGraph(a, lines, bonds), lines) : null;
    if (onium) return miniSmiles(onium);
    if (nick) return nick;
  }
  if (isGenericLabel(a.label)) return null;
  // (an N2 or O2 label given a charge, on a dative bond or none: the N–N or O–O chain the charge goes
  // on, as the molfile writer reads it, not N≡N or O=O with a charged atom; outside review of PR #1318)
  const read = readingBonds(a.label, ext, a.charge);
  const g = read !== ext ? labelGraph(a.label, read) : atomLabelGraph(a, ext, bonds);
  if (!g || !g.atoms.length || g.atoms.some((x) => x.dummy)) return null;
  // (a metal with neutral ligands written in it, PtCl2(en), PdCl2(PPh3)2, Fe(CO)5: drawn as a text
  // box of it is (Species.drawn), each ligand's lone pair a dative bond from its donor atom (carbon
  // monoxide as C≡O), so every ligand keeps the hydrogens it has as a free molecule, as the label's
  // formula counts them; a side-on ligand (cod) is drawn free beside the metal)
  // (N2 with the charge tool's + is a diazonium's N≡N: its + written in, as N≡N on a bond is no
  // structure without it; expandWithMolblock doesn't add it again)
  if (isChargedN2(a, ext)) return '[N+]#N';
  // (a contracted group is read by its own SMILES, not its name)
  const named = a.group ? '' : a.label, given = givenPairs(g, named, { ext, charge: a.charge });
  if (given) return miniSmiles(drawnComplex(g, named, ext, undefined, a.charge) ?? given);
  // (a − beside the label written in where a later atom or a boron takes it, the O of CH2CO2 or the B of BF3, as
  // the molfile writer has it: the label's written hydrogens, which say so, aren't in the drawn-out group)
  // (and the charge of a hydroxide complex written on its metal, Sn(OH)6 2−, which no engine reads without it)
  const more = a.charge < -1 && isMetal(g.atoms[0].z) ? withLabelCharge(g, a.label, a.charge, ext) : null;
  if (more && more.atoms[0].charge === a.charge && more.bonds.length > 4) return miniSmiles(more);
  if (a.charge !== -1) return miniSmiles(typedAnion(g, a.label, ext));
  const charged = withLabelCharge(g, a.label, -1, ext), at = charged.atoms.findIndex((x, i) => x.charge !== g.atoms[i].charge);
  // (an acid's OH that joins the drawing, written first in HOCH2CO2H −, has the bond in place of its hydrogen)
  const first = charged.atoms[0];
  if (ext === 1 && at > 0 && (first.z === 8 || first.z === 16) && first.hCount === 1 && g.bonds.some((b) => !b.a || !b.b)) charged.atoms = charged.atoms.map((x, i) => (i ? x : { ...x, hCount: 0 }));
  return miniSmiles(at >= 0 && ([5, 13].includes(g.atoms[at].z) || (at > 0 && !!g.atoms[0].hCount)) ? { ...charged, bonds: g.bonds } : g);
}

/** The atoms Expand Label draws a label with no bond, or one that takes none of its valence, as: aloneGraph, its charge in it. */
const aloneOf = (doc: Doc, a: Atom): MiniGraph | null => {
  const bonds = (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!);
  return bonds.length < 2 && bonds.every(outsideValence) ? aloneGraph(a, onContactsOnly(doc, a.id) && (ionAsLabel(a) || isLoneCompound(a)) ? 0 : bonds.length) : null;
};

/**
 * The SMILES Expand Label draws a label with one bond (or none) out from: labelSmiles, except that a
 * label whose bond meets another of its characters (ChemDraw's BeginAttach or EndAttach: O on the
 * CH2 of CH3CH2, as the molfile writer joins it) is written from that atom, so the bond goes to it. A
 * label kept with its own group that is the label as written can't be turned round here, so null:
 * left as it is rather than drawn joined at the wrong atom. Null too for one atom that shows fewer
 * hydrogens than an unlabeled one would have.
 */
export function oneBondSmiles(doc: Doc, drawn: Atom): string | null {
  // (a charge the label's text says too is one charge)
  const a = labelOnMetal(doc, drawn);
  const deg = doc.degree(a.id);
  const alone = aloneOf(doc, a);
  if (alone) {
    // (from the atom its hydrogen or ionic bond meets, the N of DBUH: expandWithMolblock joins it to the first)
    return miniSmiles(fromAtom(alone, contactOf(doc, a, alone)));
  }
  // (a peroxide, a disulfide and the like on a metal, which it gives a pair: the ion as it is)
  const ion = ionOnMetal(doc, drawn), pair = ion && !ion.charge ? chargedDiatomic(ion.label!, 0, 0) : undefined;
  if (pair) return miniSmiles(pair);
  // (a complex ion in square brackets whose ligands can't be joined to its metal, [Al(H2O)6] with a 3+, stays a label)
  if (a.charge && !a.group && deg === 0 && bracketedComplex(a.label ?? '')) return null;
  if (a.label && !a.group && unreadIon(a.label, (doc.adj.get(a.id) ?? []).every((id) => outsideValence(doc.bonds.get(id)!)) ? 0 : deg, a.charge)) return null;
  if (arrowFromLater(doc, a)) return null;
  const b = deg === 1 ? doc.bonds.get((doc.adj.get(a.id) ?? [])[0]) : undefined;
  // (N2 on a double bond, a diazo group: the one label whose double bond changes what it is)
  const double = !!b && joinValence(b) === 2 && a.label?.trim() === 'N2';
  // (or whose + is a carbon's on one bond, CF2+, and a halogen's on two, CH2=CF2+: read with the bonds it has)
  const cation = (n: number) => labelGraph(a.label!, n)?.atoms.some((x) => x.z === 6 && x.charge) ?? false;
  const wide = !!b && !double && !a.group && !!a.label && joinValence(b) > 1 && /[+\-−–⁺⁻]$/.test(a.label.trim()) && cation(1) !== cation(joinValence(b));
  // (an ammonium or oxonium has no bond left for the second line of a double bond: left as it is)
  if (b && joinValence(b) > 1 && a.charge === 1 && a.label && !a.group && !double && oniumGraph(a.label, atomLabelGraph(a, 1))?.atoms[0].charge) return null;
  let smi = labelSmiles(a, double ? 2 : wide ? joinValence(b) : deg, deg, !b || joinValence(b) === 1);
  if (!smi || !b || !a.label || double) return smi;
  // (a hydrogen bond to a solvent or reagent is to the atom that takes it, the O of THF, as the files have it: contactAtom)
  // (one drawn to a letter of the label, the N of CH3CONH2, goes to that atom, below)
  if (contactBond(b) && !(b.a1 === a.id ? b.beginAttach : b.endAttach) && takesContact(a)) {
    const lone = readSpecies(a.label, { fragments: true }), k = lone && !lone.drawn ? contactAtom(a.label, lone.graph) : 0;
    if (k) return miniSmiles(fromAtom(lone!.graph, k));
  }
  // (an element with fewer hydrogens shown than the valence rule gives, an N or NH on a methyl, has those
  // in the formula and in every file (shownValence): drawn out as a plain N it would become NH2, and
  // the label is that atom already, so it is left as it is)
  if (!a.group && !isChargedN2(a, deg) && shownValence(doc, a.id, labelWithoutCharge(a.label, a.z), a.z, a.charge) !== undefined) return null;
  // (the mass number of a later atom of the label, the ¹¹⁹Sn of H3SnCH2, goes on that atom, as in a file)
  if (!a.group && a.isotope && !NICKNAMES[a.label]) {
    const plain = labelGraph(a.label, wide ? joinValence(b) : deg), g = (a.charge === 1 && joinValence(b) === 1 && oniumGraph(a.label, plain)) || plain;
    const k = g ? labelIsotopeAtom(a.label, a.z, g.atoms.map((x) => x.z), a.isotope) : -1;
    if (g && k > 0 && !g.atoms[k].iso) smi = miniSmiles({ atoms: g.atoms.map((x, i) => (i === k ? { ...x, iso: a.isotope } : x)), bonds: g.bonds });
  }
  const at = b.a1 === a.id ? b.beginAttach : b.a2 === a.id ? b.endAttach : undefined;
  // (the label read for the valence the bond really gives it, as the writer reads it: none for a
  // dative bond, or for a metal's line to a later donor atom, so CH2O on a metal at its O is
  // formaldehyde's C=O)
  // (and a whole molecule on a metal from its donor atom wherever the line is drawn, as the writer joins it: metalEnds)
  const end = metalEnds(doc, a.id).get(b.id);
  const j = end ?? (at && !a.group ? labelJoinAt(a.label, joinValence(b), at, joinValence(b), otherIsMetal(doc, b, a.id)) : null);
  // (or a label that gives a metal its pair along the line, AcO⁻, CH3CO2⁻ or NH3 on Pt, as the electron
  // count and the files read it: labelGivesPair)
  const own = j?.gives || (!end && !at && !a.group && givesAlongLine(doc, a, b)) ? 0 : joinValence(b);
  // (from its first atom, too: a dative CH2O is formaldehyde wherever it joins)
  const read = own === 0 ? labelSmiles(a, 0) : smi;
  if ((!at && !end) || !read) return read;
  // (only where the writer joins it there: a label read from its text, or kept with a group that is that text)
  const g = atomLabelGraph(a, own);
  if (!g || (a.group && !readAsWritten(labelGraph(a.label, own), g))) return read;
  const k = j || !at ? j?.k ?? null : labelAtomAt(a.label, own, at, joinValence(b), otherIsMetal(doc, b, a.id), undefined, a.group ? g : null);
  if (k === null || k === 0) return read;
  // A contracted label, or one with its own charge, isotope or radical (which the writer keeps on its
  // first atom), joined at a later atom can't be drawn out from there here: left as it is, not drawn
  // joined wrongly or with its mark moved to the joining atom (a ¹³C CH3CH2 joined at its CH2)
  if (a.group || a.charge || a.isotope || a.radical) return null;
  // (read without the bond, as the molfile writer reads it: with it on the first atom, H2OPtCl joined at
  // its Pt was an oxo dihydride and the two NH3 of Cl2Pt(NH3)2 a chain. Not when the bond is one along
  // which the atom gives a metal its pair, already read without it)
  const later = new Map<number, number>();
  const first = own ? own - laterJoinValence(doc, a.id, a.label, own, undefined, later) : 0;
  const at0 = first === own || at === undefined ? k : laterAtom(a.label, own, first, at, joinValence(b), otherIsMetal(doc, b, a.id)) ?? k;
  const text = labelGraph(a.label, first);
  if (!text || at0 >= text.atoms.length || text.atoms.some((x) => x.dummy)) return null;
  // (a metal's neutral ligands give it their lone pairs here too, as labelSmiles has them: the two
  // NH3 of CH3Pt(NH3)2 joined at its Pt keep three hydrogens each)
  const given = givenPairs(text, a.label, { ext: first, later });
  const lg = given ? drawnComplex(text, a.label, first, later) ?? given : text;
  return miniSmiles(fromAtom(lg, at0));
}

/** The atom of a lone cation's or compound's graph that its one hydrogen or ionic bond meets, DBUH's N with the + or THF's O (contactAtom); 0 where it is the first. */
function contactOf(doc: Doc, a: Atom, alone: MiniGraph): number {
  const b = doc.degree(a.id) === 1 ? doc.bonds.get((doc.adj.get(a.id) ?? [])[0]) : undefined;
  return b ? contactAtom(a.label ?? '', alone, b.a1 === a.id ? b.beginAttach : b.endAttach) : 0;
}

/** Where a graph's own first atom is in the SMILES written from its atom `k`. */
function firstOf(g: MiniGraph, k: number): number {
  const turned = fromAtom(g, k), order: number[] = [], seen = new Set<number>();
  const visit = (i: number): void => { seen.add(i); order.push(i); for (const b of turned.bonds) { const to = b.a === i ? b.b : b.b === i ? b.a : i; if (!seen.has(to)) visit(to); } };
  turned.atoms.forEach((_, i) => { if (!seen.has(i)) visit(i); });
  return order.indexOf(k);
}

/** A graph with its atom `k` first, so its SMILES starts there. */
function fromAtom(g: MiniGraph, k: number): MiniGraph {
  const swap = (i: number) => (i === 0 ? k : i === k ? 0 : i);
  return { atoms: g.atoms.map((_, i) => ({ ...g.atoms[swap(i)] })), bonds: g.bonds.map((x) => ({ ...x, a: swap(x.a), b: swap(x.b) })) };
}

/**
 * Does a label give the metal on its line (to the label's first atom) its lone pair, for Expand Label
 * (labelGivesPair), drawn out as the dative arrow it is? A wedged or hashed line, which the files read
 * as the label's own bond, stays the label's own bond and is drawn again as the wedge it was where the
 * label can take one (PEt2Ph); only where it can't (an O⁻ or NH3) is it drawn as the arrow. And only
 * when the label read giving its pair is chemistry whose first atom has that pair: no atom over its
 * valence and a first atom with a pair left (an O⁻, the P of PEt2Ph, the N of NH3). A charged CO2⁻, COO⁻
 * or SO3⁻ read so would be C(=O)=[O⁻], so it keeps its own bond to the metal (Pt–C(=O)O⁻), as before.
 */
function givesAlongLine(doc: Doc, drawn: Atom, b: Bond): boolean {
  const a = labelOnMetal(doc, drawn);
  // (a double or triple line is a bond of the label's own, never one lone pair)
  if (!a.label || b.order !== 1 || !labelGivesPair(doc, a, b)) return false;
  if (!labelGivesPair(doc, a, b, { files: true }) && !labelOverValent(a.label, joinValence(b), a.charge ?? 0).length) return false;
  if (labelOverValent(a.label, 0, a.charge ?? 0).length) return false;
  const smi = labelSmiles(a, 0);
  if (!smi) return false;
  const g = parseSmiles(smi.replace(/^[/\\]/, ''));
  const x = g.atoms[0];
  if (!x || x.dummy) return false;
  if (x.charge < 0) return true;
  if (!LONE_PAIR.has(x.z) || x.charge > 0) return false;
  const used = g.bonds.filter((o) => o.a === 0 || o.b === 0).reduce((t, o) => t + (o.order === 9 ? 0 : o.order), 0) + (x.hCount ?? 0);
  return used <= (lowestValence(x.z) ?? 0);
}

/** Does a label's one bond give a metal the lone pair of a later atom of it (labelJoinAt, metalEnds), the N of CH2NH2 on Pt? */
export function oneBondGives(doc: Doc, labelId: number): boolean {
  const a = doc.atoms.get(labelId);
  const bonds = doc.adj.get(labelId) ?? [];
  const b = bonds.length === 1 ? doc.bonds.get(bonds[0]) : undefined;
  if (!a?.label || a.group || !b || outsideValence(b)) return false;
  if (metalEnds(doc, labelId).get(b.id)?.gives) return true;
  const at = b.a1 === a.id ? b.beginAttach : b.a2 === a.id ? b.endAttach : undefined;
  // (a line to its first atom: whether the label gives the metal its pair there, a carboxylate's O⁻ or
  // a phosphine's P, as the electron count and the files read it, so no * is put on a full atom)
  if (!at || ionOnMetal(doc, a)?.charge === 0) return givesAlongLine(doc, a, b);
  return labelJoinAt(a.label, joinValence(b), at, joinValence(b), otherIsMetal(doc, b, a.id)).gives;
}

/** The elements whose atoms inside a label get the hydrogens their valence asks for (miniSmiles): B, C, N, O, F, Si, P, S, Cl, Br, I. */
const FILLED = new Set([5, 6, 7, 8, 9, 14, 15, 16, 17, 35, 53]);

/**
 * SMILES for a label's atoms, from its first atom. A label in more than one piece (a salt written
 * as one label, KOtBu or LiAlH4: the metal cation and the anion) has each piece, joined by dots.
 * The stereo of a group read from SMILES (a nickname's @, @@, / and \\, MiniAtom.chiral and dbl)
 * is written again for the order the atoms are written in here. A / or \\ on the bond the label
 * joins by is written before the first atom, so the SMILES then needs the * written before it
 * (expandSmiles); else it is taken off.
 */
export function miniSmiles(g: MiniGraph): string {
  const nbrs = g.atoms.map(() => [] as { to: number; order: number }[]);
  for (const b of g.bonds) { nbrs[b.a].push({ to: b.b, order: b.order }); nbrs[b.b].push({ to: b.a, order: b.order }); }
  // (a coordination bond, order 9 from its donor (givenPairs for files): written as the dative bond it
  // is, -> from the donor, and taking none of the donor's valence)
  const donors = new Set(g.bonds.filter((b) => b.order === 9).map((b) => `${b.a}-${b.b}`));
  const seen = new Array(g.atoms.length).fill(false);
  const ringAt = new Map<number, { text: string; to: number }[]>();
  let ring = 0;
  const bondSym = (o: number, i: number, j: number) => (o === 9 ? (donors.has(`${i}-${j}`) ? '->' : '<-') : o === 2 ? '=' : o === 3 ? '#' : o === 1 && g.atoms[i].aromatic && g.atoms[j].aromatic ? '-' : '');
  const atomSym = (i: number) => {
    const x = g.atoms[i];
    const sym = SYMBOLS[x.z] ?? '*';
    const s = x.aromatic ? sym.toLowerCase() : sym;
    if (x.hCount === undefined && !x.charge && !x.iso && /^(B|C|N|O|P|S|F|Cl|Br|I|b|c|n|o|p|s)$/.test(s)) return s;
    // (a bracket atom has the hydrogens it is given and no others, so an atom inside the label that it gives
    // none of, a charged N bonded three times (CH2NMe2+) or a Si bonded three times (CH2SiMe2), gets the ones its
    // valence asks for, as an unbracketed C, N or O gets from SMILES. Only where that reading is safe: an atom of
    // the usual organic elements and Si (B, C, N, O, P, S, Si, halogens) with two or more bonds in the label, not a
    // charged carbon (C+ and C- are written as the cation or anion they are), not bonded to a metal (whose bond may
    // be ionic), and not aromatic (its hydrogens depend on its ring). The first atom of each piece is left as
    // written: its free valence is where it joins the drawing (NMe2+ on one bond stays [N+](C)C), the maintainer
    // can choose otherwise. Heavier atoms (Ge, Sn, Se, Te...) and a chain's last atom (CH2N+) keep the text's count.)
    const nb = nbrs[i].filter((n) => n.order !== 9);
    const hs = x.hCount ?? (!roots.includes(i) && FILLED.has(x.z) && !(x.z === 6 && x.charge) && !x.aromatic && nb.length >= 2
      && !nb.some((n) => n.order === 1.5 || isMetal(g.atoms[n.to].z))
      ? implicitHydrogens(x.z, nb.reduce((t, n) => t + n.order, 0), x.charge ?? 0) : 0);
    const h = hs ? (hs > 1 ? `H${hs}` : 'H') : '';
    const c = x.charge ? (x.charge > 0 ? '+' : '-') + (Math.abs(x.charge) > 1 ? Math.abs(x.charge) : '') : '';
    return `[${x.iso || ''}${s}${chiralMark(g, i, hs, parent[i], (ringAt.get(i) ?? []).map((r) => r.to), nbrs[i].filter(({ to }) => parent[to] === i).map(({ to }) => to), i === roots[0])}${h}${c}]`;
  };
  // ring closures first: bonds back to atoms already reached
  const order: number[] = [];
  const parent = new Array(g.atoms.length).fill(-1);
  const visit = (i: number) => {
    seen[i] = true;
    order.push(i);
    for (const { to } of nbrs[i]) if (!seen[to]) { parent[to] = i; visit(to); }
  };
  const roots: number[] = [];
  for (let i = 0; i < g.atoms.length; i++) if (!seen[i]) { roots.push(i); visit(i); }
  const done = new Set<string>();
  for (const b of g.bonds) {
    if (parent[b.b] === b.a || parent[b.a] === b.b) continue;
    const key = `${Math.min(b.a, b.b)}-${Math.max(b.a, b.b)}`;
    if (done.has(key)) continue;
    done.add(key);
    const n = ++ring;
    const d = n > 9 ? `%${n}` : String(n);
    const [first, second] = order.indexOf(b.a) < order.indexOf(b.b) ? [b.a, b.b] : [b.b, b.a];
    (ringAt.get(first) ?? ringAt.set(first, []).get(first)!).push({ text: bondSym(b.order, first, second) + d, to: second });
    (ringAt.get(second) ?? ringAt.set(second, []).get(second)!).push({ text: d, to: first });
  }
  const dir = doubleBondMarks(g, nbrs, parent, roots[0]);
  const write = (i: number): string => {
    let s = atomSym(i) + (ringAt.get(i) ?? []).map((r) => r.text).join('');
    const kids = nbrs[i].filter(({ to }) => parent[to] === i);
    kids.forEach(({ to, order: o }, k) => {
      const part = (dir.marks.get(`${i}-${to}`) ?? '') + bondSym(o, i, to) + write(to);
      s += k < kids.length - 1 ? `(${part})` : part;
    });
    return s;
  };
  return dir.lead + roots.map(write).join('.');
}

/**
 * Put a ligand's template on the metal its label hangs from, in place of the label (or, for a
 * ligand's name on its own, the free ligand where the name was); `full`: its drawing in full,
 * when loaded. Returns the new atoms, or null when there is no template. Call inside an edit.
 */
export function expandLigand(doc: Doc, labelId: number, full = false): number[] | null {
  const a = doc.atoms.get(labelId);
  // a ligand's name on its own (BINAP as a reagent): the free ligand, drawn where the name was
  const free = a && !doc.degree(a.id) && nameStandsForGroup(a) ? freeLigandFor(a.label, full) : null;
  if (a && free) {
    const at = { x: a.x, y: a.y };
    doc.removeAtom(a.id);
    const placed = placeFreeLigand(doc, free, at, a.s ?? 1, a.color);
    tookPlace(doc, a, placed);
    // (the name's atom-atom map number and atom number go to the ligand's donor atom)
    passNumbers(doc, a, placed[free.attach] ?? placed[0] ?? -1);
    passCharge(doc, a, placed, placed[free.attach] ?? placed[0]);
    return placed;
  }
  const id = a && ligandTemplateFor(doc, a);
  const base = id ? templateById(id) : undefined;
  const m = a && metalOf(doc, a);
  if (!a || !base || !m) return null;
  const d = Math.max(1e-9, dist(a, m));
  const dir = { x: (a.x - m.x) / d, y: (a.y - m.y) / d };
  const at = { x: a.x, y: a.y };
  const old = (doc.adj.get(a.id) ?? []).map((b) => doc.bonds.get(b)!).find((b) => b.a1 === m.id || b.a2 === m.id);
  doc.removeAtom(a.id);
  const L = doc.style.bondLength * (m.s ?? 1);
  // drawn in full: its own clean drawing, turned whichever way has most room among the metal's
  // other ligands (drawing out each label on the usual drawing crowds a chelate's backbone)
  const whole = full && id ? FULL?.get(id) : undefined;
  const put = (t: Template): number[] => {
    const ignore = new Set([m.id]);
    // one donor (PPh3, CO, py): it goes where the label was, so the metal's bonds keep their length
    const donors = t.bonds.filter(([i, j]) => i === t.attach || j === t.attach).map(([i, j]) => (i === t.attach ? j : i));
    // (one drawn in full straight along the bond: turned another way, the metal would come down on its rings)
    const pls = (t === whole && donors.length === 1 && !t.hapto?.length ? donorPlacements(t, donors[0], m, dir, L) : atomPlacements(t, m, dir, L, false))
      .map((pl) => ({ pl, c: crowdingOf(doc, t, pl, ignore) })).sort((p, q) => p.c - q.c);
    const ids = placeTemplate(doc, t, pls[0].pl, { existing: new Map([[t.attach, m.id]]), scale: m.s, noMerge: true });
    const real = ids.filter((x) => x !== m.id);
    // (with the middle of each hapto bond, an atom of the drawing too, or it stays out of the label's group)
    const middles = haptoBonds(doc, m.id).filter(({ centre }) => centre.multi!.every((x) => real.includes(x)));
    const added = [...real, ...middles.map(({ centre }) => centre.id)];
    if (a.color) for (const x of added) doc.updateAtom(x, { color: a.color });
    tookPlace(doc, a, added);
    // (the label's atom-atom map number and atom number go to its first donor atom: PPh3's P, one of
    // dppe's two P or acac's two O, or for a π-ligand (Cp, COD) the first atom of its hapto bond to the metal)
    const onMetal = t.hapto?.find(([h]) => h === t.attach)?.[1][0];
    const first = donors.length ? donors[0] : onMetal ?? t.atoms.findIndex((_, i) => i !== t.attach);
    passNumbers(doc, a, first >= 0 ? ids[first] ?? -1 : -1);
    if (first >= 0 && ids[first] !== undefined) passCharge(doc, a, real, ids[first], m.id);
    if (old) {
      passMetalBond(doc, old, a.id, m.id, donors.map((i) => ids[i]));
      passHaptoBond(doc, old, a.id, middles.map(({ bond }) => bond), donors.length + middles.length === 1);
    }
    if (donors.length === 1 && !t.hapto?.length) {
      const dn = doc.atoms.get(ids[donors[0]])!;
      const dx = at.x - dn.x, dy = at.y - dn.y;
      if (Math.hypot(dx, dy) > 0.5) doc.moveAtoms(added, dx, dy);
    }
    return [...ids, ...middles.map(({ centre }) => centre.id)];
  };
  if (whole) return put(whole);
  return put(base);
}

/**
 * A ligand label's own charge (acac with a −) goes on its donor atom, or a negative one on the atom
 * the molfile writer gives it (negativeChargeSite), so the drawn ligand is the ion the label was.
 * A charge of two or more is shared among the donors (chargeSites), one each: salen's 2− is a − on each O.
 */
function passCharge(doc: Doc, a: Atom, ids: readonly number[], head: number, metal?: number): void {
  if (!a.charge) return;
  const atoms = ids.map((id) => doc.atoms.get(id)!);
  const place = new Map(ids.map((id, i) => [id, i]));
  const bonds = [...new Set(ids.flatMap((id) => doc.adj.get(id) ?? []))].map((bid) => doc.bonds.get(bid)!)
    .flatMap((b) => { const p = place.get(b.a1), q = place.get(b.a2); return p === undefined || q === undefined ? [] : [{ a: p, b: q, order: b.order }]; });
  const sites = Math.abs(a.charge) > 1 ? chargeSites(doc, atoms, bonds, a.charge, metal) : null;
  if (sites) { for (const x of sites) doc.updateAtom(x.id, { charge: Math.sign(a.charge) }); return; }
  const at = atoms[negativeChargeSite(atoms, ids.map((id) => doc.valenceSum(id)), ids.indexOf(head), a.charge, undefined, bonds)];
  doc.updateAtom(at.id, { charge: (at.charge ?? 0) + a.charge });
}

/**
 * The atoms of a drawn ligand that take a charge of two or more, one unit each, or null when there are too
 * few. A negative one as negativeChargeSites says (salen's, BINOL's and oxalate's O, a porphyrin's N). A positive
 * one goes on the N, P, As, O or S bonded to the metal when each of those is a neutral donor, full without the
 * metal (bpy's two N, dppe's two P): anywhere else it would change the hydrogens, so it stays on one atom.
 */
function chargeSites(doc: Doc, atoms: readonly Atom[], bonds: { a: number; b: number; order: number }[], q: number, metal?: number): Atom[] | null {
  const n = Math.abs(q), toMetal = (x: Atom) => (metal === undefined ? null : doc.bondBetween(metal, x.id));
  const plain = new Set(atoms.flatMap((x, i) => (!x.charge && !x.label && !x.multi ? [i] : [])));
  // (by its bonds in the ligand alone: an imine's N or a ketone's O is full there)
  const open = (i: number): boolean => {
    const own = bonds.reduce((t, b) => t + (b.a === i || b.b === i ? b.order : 0), 0);
    return (lowestValence(atoms[i].z) ?? 0) - Math.ceil(own - 1e-6) >= 1;
  };
  if (q > 0) {
    // (a donor drawn with its hydrogens or groups as a label, NH2 or PPh2, is full as written)
    const on = atoms.flatMap((x, i) => (toMetal(x) ? [i] : []));
    const neutral = on.every((i) => !atoms[i].charge && !atoms[i].multi && [7, 8, 15, 16, 33].includes(atoms[i].z) && (!!atoms[i].label || !open(i)));
    return neutral && on.length >= n ? on.slice(0, n).map((i) => atoms[i]) : null;
  }
  return negativeChargeSites(atoms, bonds, n, (i) => plain.has(i))?.map((i) => atoms[i]) ?? null;
}

/** The look of the bond a π-ligand's label hung from its metal by, on the hapto bonds drawn in its place: one alone keeps its kind and direction too (a wedge). */
function passHaptoBond(doc: Doc, old: Bond, label: number, lines: readonly Bond[], alone: boolean): void {
  const { color, s, boldWidth, hashSpacing, marginWidth, bondLength, bondSpacing } = old;
  const look = Object.fromEntries(Object.entries({ color, s, boldWidth, hashSpacing, marginWidth, bondLength, bondSpacing }).filter(([, v]) => v !== undefined));
  for (const b of lines) {
    // (bondHapto draws it from the metal)
    const turned = alone && old.a1 === label;
    doc.updateBond(b.id, { ...look, ...(alone ? { display: old.display } : {}), ...(turned ? { a1: b.a2, a2: b.a1 } : {}) });
  }
}

/**
 * The bond a ligand's label hung from its metal by, passed on to the bonds of the ligand drawn in its
 * place: a ligand with one donor (PPh3, CO) keeps the bond as it was drawn (a wedge, a dative arrow,
 * its color and widths), a chelate its color and widths, as one bond's wedge doesn't say which way its others go.
 */
function passMetalBond(doc: Doc, old: Bond, label: number, metal: number, donors: readonly number[]): void {
  // (the label's attach character goes with its characters; the metal's own stays)
  const { id: _id, a1, a2, order, display, beginAttach, endAttach, ...rest } = old;
  void _id; void a2;
  for (const d of donors) {
    const now = doc.bondBetween(metal, d);
    if (!now) continue;
    const { color, s, boldWidth, hashSpacing, marginWidth, bondLength, bondSpacing } = rest;
    if (donors.length > 1) {
      const look = { color, s, boldWidth, hashSpacing, marginWidth, bondLength, bondSpacing };
      doc.updateBond(now.id, Object.fromEntries(Object.entries(look).filter(([, v]) => v !== undefined)));
      continue;
    }
    // (a double line to a CO drawn C≡O has no room on its carbon)
    const z = doc.atoms.get(d)!;
    const fits = order <= 1 || doc.valenceSum(d) - now.order + order <= (maxValence(z.z, z.charge) ?? 0);
    const mine = a1 === label ? endAttach : beginAttach;
    doc.removeBond(now.id);
    doc.addBond(a1 === label ? d : metal, a1 === label ? metal : d, fits ? order : 1, display,
      { ...rest, ...(mine !== undefined ? a1 === label ? { endAttach: mine } : { beginAttach: mine } : {}) });
  }
}

/** The atoms a label was drawn out as take its place in its group and in what names it (its compound number, its step, a frame). */
export function tookPlace(doc: Doc, a: Atom, ids: readonly number[]): void {
  joinGroupOf(doc, a, ids);
  nameInPlaceOf(doc, 'a' + a.id, ids);
}

interface RawMol { atoms: { x: number; y: number; sym: string; chg: number; iso?: number; val?: number; rad?: number }[]; bonds: [number, number, number, number?][] }

function readMolblock(mb: string): RawMol {
  const lines = mb.split(/\r?\n/);
  // (the engine writes V3000 for a molecule with a dative bond, a metal label's ligand given as a
  // lone pair: read when it has one; any other V3000 is left unread, as before, and so is one with
  // what readV3000 doesn't read, stereo groups (a collection) or a radical (RAD=), so neither is lost)
  if (/V3000/.test(lines[3] ?? '')) {
    const dative = lines.some((l) => /^M {2}V30 \d+ 9 \d+ \d+/.test(l));
    const more = lines.some((l) => /^M {2}V30 BEGIN COLLECTION/.test(l) || /^M {2}V30 \d+ .*\bRAD=/.test(l));
    return dative && !more ? readV3000(lines) : { atoms: [], bonds: [] };
  }
  // (only the atom and bond lines the file has, however many its counts line claims)
  const table = v2000Lines(lines) ?? { atoms: [], bonds: [] };
  const atoms: RawMol['atoms'] = [];
  const massDiff: RawMol['atoms'] = [];
  for (const l of table.atoms) {
    const sym = l.slice(31, 34).trim();
    // (D and T, which some molfiles write for deuterium and tritium, are hydrogen with a mass)
    // vvv, the valence the engine states (its hydrogens included; 15 is none): BIOVIA CTfile Formats
    const vvv = parseInt(l.slice(48, 51), 10);
    // (and the atom line's mass difference, read as the file reader reads it: v2000LineMass)
    const dm = v2000LineMass(l);
    const a = { x: parseFloat(l.slice(0, 10)), y: -parseFloat(l.slice(10, 20)), sym: sym === 'D' || sym === 'T' ? 'H' : sym, chg: 0, ...(sym === 'D' ? { iso: 2 } : sym === 'T' ? { iso: 3 } : dm ? { iso: dm } : {}), ...(vvv > 0 && vvv < 15 ? { val: vvv } : {}) };
    atoms.push(a);
    if (dm) massDiff.push(a);
  }
  const bonds: RawMol['bonds'] = [];
  for (const l of table.bonds) {
    // (and its stereo, 1 a wedge and 6 a hashed wedge from its first atom, and 3 a double bond whose
    // E or Z isn't given: CTfile Formats)
    const st = parseInt(l.slice(9, 12), 10);
    bonds.push([parseInt(l.slice(0, 3), 10) - 1, parseInt(l.slice(3, 6), 10) - 1, parseInt(l.slice(6, 9), 10), st === 1 || st === 6 || (st === 3 && l.slice(6, 9).trim() === '2') ? st : 0]);
  }
  // charges and isotopes (CTfile format: M  CHG, M  ISO and M  RAD, each a count then atom–value pairs; the first M  ISO line drops
  // the atom block's mass differences, as the file reader does), read after the counts line only: a title that reads
  // "M  CHG" is not one
  for (const l of lines.slice(4)) {
    const chg = l.startsWith('M  CHG'), iso = l.startsWith('M  ISO'), rad = l.startsWith('M  RAD');
    if (!chg && !iso && !rad) continue;
    if (iso) for (const a of massDiff.splice(0)) delete a.iso;
    const n = parseInt(l.slice(6, 9), 10);
    for (let k = 0; k < n; k++) {
      const at = atoms[parseInt(l.slice(10 + k * 8, 13 + k * 8), 10) - 1];
      const v = parseInt(l.slice(14 + k * 8, 17 + k * 8), 10);
      if (!at || !Number.isFinite(v)) continue;
      if (chg) at.chg = v; else if (iso) at.iso = v; else at.rad = v;
    }
  }
  return { atoms, bonds };
}

/**
 * A V3000 molfile's atoms and bonds as readMolblock gives a V2000 one's (BIOVIA CTfile Formats,
 * V3000: an atom's CHG=, MASS= and VAL= (-1 is none, 0 or missing is the default); a bond's CFG=, 1 a
 * wedge and 3 a hashed wedge from its first atom, and 2 on a double bond, E or Z not given). Only the atoms and bonds of its one connection table.
 */
function readV3000(lines: string[]): RawMol {
  const atoms: RawMol['atoms'] = [];
  const bonds: RawMol['bonds'] = [];
  const index = new Map<string, number>();
  let block = '';
  for (const raw of joinV3000(lines)) {
    const l = raw.replace(/^M {2}V30 /, '');
    if (l.startsWith('BEGIN ')) { block = l.slice(6).trim(); continue; }
    if (l.startsWith('END ')) { block = ''; continue; }
    const w = l.trim().split(/\s+/);
    const key = (name: string) => { const kv = w.find((x) => x.startsWith(name + '=')); return kv ? parseInt(kv.slice(name.length + 1), 10) : NaN; };
    if (block === 'ATOM' && w.length >= 5) {
      const sym = w[1];
      const chg = key('CHG'), mass = key('MASS'), val = key('VAL');
      index.set(w[0], atoms.length);
      atoms.push({ x: parseFloat(w[2]), y: -parseFloat(w[3]), sym: sym === 'D' || sym === 'T' ? 'H' : sym, chg: Number.isFinite(chg) ? chg : 0,
        ...(sym === 'D' ? { iso: 2 } : sym === 'T' ? { iso: 3 } : Number.isFinite(mass) ? { iso: mass } : {}),
        ...(val === -1 ? { val: 0 } : val > 0 ? { val } : {}) });
    } else if (block === 'BOND' && w.length >= 4) {
      const i = index.get(w[2]), j = index.get(w[3]);
      if (i === undefined || j === undefined) continue;
      const cfg = key('CFG');
      bonds.push([i, j, parseInt(w[1], 10), cfg === 1 ? 1 : cfg === 3 ? 6 : cfg === 2 && w[1] === '2' ? 3 : 0]);
    }
  }
  return { atoms, bonds };
}

/**
 * Where a label's own charge goes when it is drawn out: `at` the atom taking it (the head, or for a
 * negative charge the head's valence can't take, the group's O, S or N with a hydrogen, as
 * negativeChargeSite says and the molfile writer reads it), and `dropH` an explicit hydrogen on that
 * atom the charge replaces (-1 for none). `outside` is the head's bond total outside the molfile.
 */
function labelChargeSite(raw: RawMol, head: number, q: number, dummy: number, outside = 0, /** The metal of a CpSn on its own. */ ring?: number): { at: number; dropH: number } {
  if (q >= 0) return { at: q && ring !== undefined ? ring : head, dropH: -1 };
  const zs: { z: number; charge: number; hCount?: number }[] = raw.atoms.map((p) => ({ z: elementNumber(p.sym) ?? 0, charge: p.chg }));
  const used = raw.atoms.map(() => 0);
  const hOn = raw.atoms.map(() => -1);
  for (const [i, j, o] of raw.bonds) {
    const v = o === 4 ? 1.5 : o;
    used[i] += v; used[j] += v;
    if (zs[j].z === 1 && i !== dummy) hOn[i] = j;
    if (zs[i].z === 1 && j !== dummy) hOn[j] = i;
  }
  // (a carbon the engine left an electron on, the CH of MeO2CCHCO2Me, has the hydrogens its text writes and no more: the charge is its)
  raw.atoms.forEach((p, i) => { if (p.rad && (i !== head || !outside) && zs[i].z === 6) zs[i].hCount = Math.max(0, 3 - Math.ceil(used[i] - 1e-6)); });
  used[head] += outside;
  // (the * stands for the atom the label hangs from: not an atom of the group)
  const atoms = dummy >= 0 ? zs.map((x, i) => (i === dummy ? { z: 0 } : x)) : zs;
  const at = negativeChargeSite(atoms, used, head, q, (i) => hOn[i] >= 0 || (zs[i].z !== 0 && implicitH(zs[i].z, used[i])), raw.bonds.map(([a, b, o]) => ({ a, b, order: o === 4 ? 1.5 : o })));
  return { at, dropH: at !== head && hOn[at] >= 0 && !(implicitH(zs[at].z, used[at])) ? hOn[at] : -1 };
}

/** Whether the molfile of a label has the charge beside it on its atoms already, a carboxylate's [O-] or a borate's [B-] or a stannate's [Sn-2], or, on `one` bond, an ammonium's [N+] (labelSmiles). */
const writtenIn = (a: Atom, raw: RawMol, one = false): boolean => !a.group && !!a.label && !labelCharge(a.label)
  && raw.atoms.reduce((t, p) => t + p.chg, 0) === a.charge && (a.charge < 0 || (a.charge === 1 && ((one && !!oniumGraph(a.label, atomLabelGraph(a, 1))) || !!oniumGraph(a.label, atomLabelGraph(a, 0), 0))));

const implicitH = (z: number, used: number) => implicitHydrogens(z, Math.ceil(used - 1e-6), 0) > 0;

const isDummy = (sym: string) => sym === '*' || sym === 'R' || sym === 'R#' || sym === 'A';

/**
 * The numbers an atom carries (its atom-atom map number, atom number and how it is shown) go to the
 * atom that replaces it, and so do a label's own isotope and radical, which are its first atom's
 * (a ¹⁸O OMe, as a file reader keeps them beside the label's text), unless that atom has its own.
 */
function passNumbers(doc: Doc, from: Atom, to: number): void {
  if (to < 0) return;
  const target = doc.atoms.get(to);
  const mine: Partial<Atom> = {
    // (only when that atom is the label's own element, as the molfile writer puts them: HN on a
    // deuterium doesn't give its N mass 2)
    ...(from.isotope && target && !target.isotope && labelMarksGoTo(from.z, target.z, from.group ? null : from.label, from.isotope) ? { isotope: from.isotope } : {}),
    ...(from.radical && target && !target.radical && labelMarksGoTo(from.z, target.z, from.group ? null : from.label, 'radical') ? { radical: from.radical } : {}),
    ...(from.mapNo ? { mapNo: from.mapNo } : {}),
    ...(from.ownNumber ? { ownNumber: from.ownNumber } : {}),
    ...(from.atomNumber !== undefined ? { atomNumber: from.atomNumber } : {}),
    ...(from.showNumber !== undefined ? { showNumber: from.showNumber } : {}),
    ...(from.numberLabel ? { numberLabel: { ...from.numberLabel } } : {}),
  };
  if (Object.keys(mine).length) doc.updateAtom(to, mine);
}

/**
 * The SMILES the chemistry engine is asked for to expand a label: with a * where it joins when it
 * hangs by one ordinary bond. One hanging by a dative, ionic, hydrogen or partial bond (a pyridine
 * on a metal), or by a metal's line to a later donor atom of it (oneBondGives), has none: that bond isn't part of the group's valence, and is drawn again as it was
 * (review of PR #1074).
 */
export function expandSmiles(doc: Doc, labelId: number, smiles: string): string {
  const bonds = doc.adj.get(labelId) ?? [];
  const b = bonds.length === 1 ? doc.bonds.get(bonds[0]) : undefined;
  // (a / or \\ before the first atom, on the bond the label joins by, needs that *: else taken off)
  return b && !outsideValence(b) && !oneBondGives(doc, labelId) ? '*' + smiles : smiles.replace(/^[/\\]/, '');
}

/**
 * Does a label's group give any double bond its E or Z (/ or \\ in its SMILES)? Then one the engine
 * says has none (a mark on one side only, marks that clash: stereo 3 in its molfile) is drawn crossed,
 * not plain, which would show an E or Z the group never gave. A group with no marks is drawn as laid out.
 */
function givesEZ(a: Atom, ext: number): boolean {
  return /[/\\]/.test(a.group ?? (a.label ? NICKNAMES[a.label] : undefined) ?? '') || !!atomLabelGraph(a, ext)?.atoms.some((x) => x.dbl?.length);
}

/** Makes plain a wedge from a label that doesn't say which side its groups are on, CMe(OH): it showed no R or S, and where the groups are put would make one up. `more`: other wedges from it to make plain too. */
export function plainWedges(doc: Doc, id: number, more: readonly number[] = []): void {
  const wedges = [...unsaidWedges(doc, doc.atoms.get(id)), ...more];
  for (const bid of wedges) doc.updateBond(bid, { display: 'solid' });
  // (nor an and/or mark, which says how sure an R or S is, unless a wedge stays on the label's first atom: the CHMe of CHMeCMe(OH))
  const far = labelBridge(doc, doc.atoms.get(id))?.second;
  const stays = (doc.adj.get(id) ?? []).some((bid) => bid !== far && wedgeEnd(doc, doc.bonds.get(bid)!)?.at === id);
  if (wedges.length && !stays && doc.atoms.get(id)!.enhStereo) doc.updateAtom(id, { enhStereo: undefined });
}

/**
 * Replace a label by the structure in a molfile (laid out from "*" + its SMILES, the * standing
 * for the atom the label hangs from): the * goes on that atom, the label's first atom where
 * the label was, the rest turned whichever way is least crowded. Call inside an edit.
 */
export function expandWithMolblock(doc: Doc, labelId: number, molblock: string): number[] {
  const a = labelOnMetal(doc, doc.atoms.get(labelId)!);
  const raw = readMolblock(molblock);
  // (a molfile with no atom lines read, as the engine writes V3000 for *[CH3][Na] with its dative
  // bond: not expanded (no atoms added), and the label left as it is, rather than an error; nor one
  // with nothing but the * read)
  if (!raw.atoms.some((x) => !isDummy(x.sym))) return [];
  plainWedges(doc, labelId);
  const L = doc.style.bondLength * (a.s ?? 1);
  const bondIds = doc.adj.get(a.id) ?? [];
  const old: Bond | undefined = bondIds.length === 1 ? doc.bonds.get(bondIds[0]) : undefined;
  const nb = old ? doc.atoms.get(old.a1 === a.id ? old.a2 : old.a1)! : null;
  // (a metal's line to a later donor atom of the label, the N of CH3CH2NH2: that atom's lone pair)
  const gives = oneBondGives(doc, labelId);
  // (superoxide on a plain line, O2⁻: its unpaired electron is on the far atom and its − on the metal, M⁻–O–O•, as Electron Count reads
  // the label; M–O–O⁻ is a peroxide, one oxidation state higher)
  const shared = !!nb && !!old && !gives && !outsideValence(old) && ionOnMetal(doc, doc.atoms.get(labelId)!)?.charge === -1;
  // (on a metal whose label says its charge, Fe2+, or has counterions, K3[Fe(CN)5], there is no place for that −: left as it is)
  if (shared && nb.label && (labelCharge(nb.label) || labelSaysCharge(nb.label, 1))) return [];
  const crossed = givesEZ(a, old && !outsideValence(old) ? joinValence(old) : 0);
  const dummy = raw.atoms.findIndex((x) => isDummy(x.sym));
  const first = dummy >= 0 ? raw.bonds.find((b) => b[0] === dummy || b[1] === dummy) : undefined;
  const f = first ? (first[0] === dummy ? first[1] : first[0]) : 0;
  let sum = 0, n = 0;
  for (const [i, j] of raw.bonds) if (i !== dummy && j !== dummy) { sum += Math.hypot(raw.atoms[i].x - raw.atoms[j].x, raw.atoms[i].y - raw.atoms[j].y); n++; }
  const k = n ? L / (sum / n) : L;
  const origin = raw.atoms[f];
  // turned so the * → first atom bond lies along the drawn bond; either way over
  // (with no *, a group hanging by a dative or ionic bond (a pyridine on a metal), its atoms are
  // turned to lie away from the atom it hangs from; review of PR #1074)
  const mid = raw.atoms.length ? { x: raw.atoms.reduce((t, p) => t + p.x, 0) / raw.atoms.length, y: raw.atoms.reduce((t, p) => t + p.y, 0) / raw.atoms.length } : origin;
  const away = Math.hypot(mid.x - origin.x, mid.y - origin.y) > 1e-6;
  const angle = nb && dummy >= 0 ? angleOf({ x: a.x - nb.x, y: a.y - nb.y }) - angleOf({ x: origin.x - raw.atoms[dummy].x, y: origin.y - raw.atoms[dummy].y })
    : nb && away ? angleOf({ x: a.x - nb.x, y: a.y - nb.y }) - angleOf({ x: mid.x - origin.x, y: mid.y - origin.y }) : 0;
  const placeAt = (mirror: boolean) => raw.atoms.map((p): Vec => {
    let x = p.x - origin.x, y = p.y - origin.y;
    if (mirror && dummy >= 0) {
      // mirrored across the line through the * and the first atom
      const ax = raw.atoms[dummy].x - origin.x, ay = raw.atoms[dummy].y - origin.y, al = Math.hypot(ax, ay) || 1;
      const ux = ax / al, uy = ay / al, dp = x * ux + y * uy;
      x = 2 * dp * ux - x; y = 2 * dp * uy - y;
    }
    const c = Math.cos(angle), s = Math.sin(angle);
    return { x: a.x + k * (x * c - y * s), y: a.y + k * (x * s + y * c) };
  });
  const crowd = (pts: Vec[]) => {
    let c = 0;
    pts.forEach((p, i) => {
      if (i === dummy || i === f) return;
      for (const o of doc.atomsNear(p, L * 1.2)) if (o.id !== a.id && o.id !== nb?.id) c += (L * 1.2 - dist(o, p)) / L;
    });
    return c;
  };
  const opts = [placeAt(false), placeAt(true)];
  const mirrored = crowd(opts[1]) < crowd(opts[0]) - 1e-6;
  const pts = mirrored ? opts[1] : opts[0];
  const extra = a.s && a.s !== 1 ? { s: a.s } : {};
  const ids: number[] = [];
  // the label's own charge (kept apart from its text: PPh3 with a +) goes on its first atom, or a
  // negative one on the atom the molfile writer gives it (CO2 − is the carboxylate's O⁻; review F398)
  // (none to add where its SMILES has it already, [N+]#N, a carboxylate's [O-] or a borate's [B-]: labelSmiles)
  const alone = aloneOf(doc, a);
  // (C2F5 or SnSO4 with no bond is what its formula says: an atom the label gives no hydrogen keeps the
  // engine's unpaired electron, as does NO2 on its own, nitrogen dioxide; OH, CH3 or SiMe3 on its own is still drawn out as water, methane or the silane)
  const written = !nb && !!a.label && !a.group && !a.charge && (!NICKNAMES[a.label] || a.label === 'NO2') && !!labelGraph(a.label, 0)?.atoms.some((x) => x.hCount === 0);
  // (its unpaired electron is one of the drawn atoms' already)
  const from = alone && a.radical ? { ...a, radical: undefined } : a;
  const q = shared || alone || (isChargedN2(a, 1) && raw.atoms[f]?.chg === 1) || writtenIn(a, raw, !!nb && !gives) ? 0 : a.charge ?? 0;
  const ring = q > 0 && !nb && a.label ? metalAfterRing(a.label, raw.atoms.map((p) => elementNumber(p.sym) ?? 0), !!a.group) : -1;
  const site = labelChargeSite(raw, f, q, dummy, 0, ring < 0 ? undefined : ring);
  // (at the far end of the chain only: the trisulfide's middle S has its two bonds)
  const far = (i: number) => i !== f && raw.bonds.filter((b) => (b[0] === i || b[1] === i) && b[0] !== dummy && b[1] !== dummy).length < 2;
  raw.atoms.forEach((p, i) => {
    if (i === dummy || i === site.dropH) { ids.push(-1); return; }
    const z = elementNumber(p.sym);
    const charge = p.chg + (i === site.at ? q : 0);
    ids.push(doc.addAtom(pts[i].x, pts[i].y, z ?? 6, { ...extra, charge, label: z === undefined ? p.sym : null, ...(p.iso ? { isotope: p.iso } : {}), ...(shared && far(i) ? { radical: 'doublet' as const } : {}), ...((alone || written) && p.rad ? { radical: p.rad === 1 ? 'singlet' : p.rad === 2 ? 'doublet' : 'triplet' } : {}), ...(a.color ? { color: a.color } : {}) }).id);
  });
  // (a wedge or hashed wedge as the engine drew it, from its first atom, swapped when the group
  // is placed mirrored so each centre keeps its configuration (@ or / marks in a nickname's SMILES)
  // (stereo 3: a double bond the group's marks leave E or Z, drawn crossed)
  const look = (st: number | undefined, mirror: boolean): BondDisplay => !st ? 'solid' : st === 3 ? (crossed ? 'wavy' : 'solid') : (st === 1) !== mirror ? 'wedge' : 'hashWedge';
  for (const [i, j, o, st] of raw.bonds) {
    if (i === dummy || j === dummy || ids[i] < 0 || ids[j] < 0) continue;
    // (a coordination bond, type 9, a metal label's ligand's lone pair: the dative arrow from its donor)
    if (o === 9) { doc.addBond(ids[i], ids[j], 1, 'dative', { ...extra, display: 'dative' }); continue; }
    doc.addBond(ids[i], ids[j], o === 4 ? 1.5 : o, look(st, mirrored), extra);
  }
  // (a wedge from the first atom to the *, the bond the label hangs from, goes on that bond)
  const toStar = first && first[0] === f && first[3] ? look(first[3], mirrored) : null;
  // An element with no rule for its hydrogens here (Al of LiAlH4's AlH4−) gets the ones the engine
  // states (its valence less its bonds) drawn as atoms, so none are lost
  const hIds: number[] = [];
  raw.atoms.forEach((p, i) => {
    const z = elementNumber(p.sym);
    if (ids[i] < 0 || z === undefined || z === 1 || hasImplicitH(z) || !p.val) return;
    const bonded = raw.bonds.filter(([u, v]) => (u === i || v === i) && u !== dummy && v !== dummy);
    // (a dative bond counts for the atom taking the pair, as the engine states its valence, and not for its donor)
    const used = bonded.reduce((t, [, v, o]) => t + (o === 9 ? (v === i ? 1 : 0) : o === 4 ? 1.5 : o), 0) + (i === f && old && !outsideValence(old) ? old.order : 0);
    const h = Math.round(p.val - used);
    if (h <= 0 || h > 9) return; // (nine at most: ReH9 2−)
    const at = doc.atoms.get(ids[i])!;
    const dirs = doc.neighbors(at.id).map((n) => angleOf({ x: n.x - at.x, y: n.y - at.y }));
    if (i === f && nb) dirs.push(angleOf({ x: nb.x - at.x, y: nb.y - at.y }));
    // (atoms close by with no bond to it, the Li⁺ of LiAlH4, take a direction too, so no hydrogen is
    // put on top of one; review of PR #1074)
    const bondedIds = new Set([at.id, ...doc.neighbors(at.id).map((n) => n.id), ...(i === f && nb ? [nb.id] : [])]);
    for (const o of doc.atomsNear(at, L * 1.2)) if (!bondedIds.has(o.id) && dist(o, at) > 1e-6) dirs.push(angleOf({ x: o.x - at.x, y: o.y - at.y }));
    for (const ang of freeAngles(dirs, h)) {
      const hAtom = doc.addAtom(at.x + L * Math.cos(ang), at.y + L * Math.sin(ang), 1, { ...extra, ...(a.color ? { color: a.color } : {}) });
      doc.addBond(at.id, hAtom.id, 1, 'solid', extra);
      hIds.push(hAtom.id);
    }
  });
  // (its first atom first, by which a reaction step names it)
  const drawn = [...ids, ...hIds].filter((id) => id >= 0);
  tookPlace(doc, a, ids[f] >= 0 ? [ids[f], ...drawn.filter((id) => id !== ids[f])] : drawn);
  if (old && nb) {
    // the bond the label hung from now goes to its first atom, drawn as it was
    const { id: _id, a1, a2, ...rest } = old;
    void _id;
    // (the label's atom-atom map number and atom number go to the atom that takes its place, as the
    // in-place expansion below keeps them on the atom it keeps)
    // (its own first atom's still, where the bond meets a later one)
    const contact = alone ? contactOf(doc, a, alone) : 0, own = contact && dummy < 0 ? firstOf(alone!, contact) : f;
    passNumbers(doc, from, ids[own] >= 0 ? ids[own] : ids[f] >= 0 ? ids[f] : ids.find((id) => id >= 0) ?? -1);
    doc.removeAtom(a.id);
    if (shared) doc.updateAtom(nb.id, { charge: nb.charge - 1 });
    // (a lone pair given, drawn as the dative arrow from the donor it is, so the drawn N or O keeps
    // the hydrogens the label gave it: a plain line from a drawn N to a metal is the N's own bond)
    if (gives) {
      // (the label's attach character goes with its characters; the neighbor's own label's stays, at
      // the arrow's end)
      const { beginAttach, endAttach, ...plain } = rest;
      const theirs = a1 === a.id ? endAttach : beginAttach;
      doc.addBond(ids[f], a1 === a.id ? a2 : a1, 1, 'dative', { ...plain, display: 'dative', ...(theirs !== undefined ? { endAttach: theirs } : {}) });
    }
    else {
      // (the label's attach character goes with its characters; the other end's, the neighbor's own label's, stays)
      const { beginAttach, endAttach, ...kept } = rest;
      const own = { ...kept, ...(a1 !== a.id && beginAttach !== undefined ? { beginAttach } : {}), ...(a2 !== a.id && endAttach !== undefined ? { endAttach } : {}) };
      // (drawn from the first atom: the neighbor's attach character is then the end attach)
      if (toStar && rest.order === 1 && rest.display === 'solid') {
        const theirs = a1 === a.id ? endAttach : beginAttach;
        doc.addBond(ids[f], a1 === a.id ? a2 : a1, rest.order, toStar, { ...kept, display: toStar, ...(theirs !== undefined ? { endAttach: theirs } : {}) });
      } else doc.addBond(a1 === a.id ? ids[f] : a1, a2 === a.id ? ids[f] : a2, rest.order, rest.display, own);
    }
    // A chelate's label on a metal over a group other than the one its name stands for, with the
    // same donor atoms (an iPr pincer under PNP: sameDonorAtoms), is bonded by all its donor atoms,
    // not one: each other donor gets a dative bond to the metal (chelateDonors)
    // (only for a label bonded by a single bond, drawn plain, wedged, bold or as a dative arrow: a
    // partial, ionic, hydrogen or wavy one stays what it was)
    if (isMetalAtom(nb) && a.label && rest.order === 1 && !['ionic', 'hydrogen', 'wavy', 'wavyWedge'].includes(rest.display) && !nameStandsForGroup(a) && sameDonorAtoms(a)) {
      for (const i of chelateDonors(a.label, raw, f, ids)) doc.addBond(ids[i], nb.id, 1, 'dative', extra);
    }
  } else {
    // (or, when that atom isn't drawn, the first that is)
    passNumbers(doc, from, ids[f] >= 0 ? ids[f] : ids.find((id) => id >= 0) ?? -1);
    doc.removeAtom(a.id);
  }
  return drawn;
}

/**
 * The atoms of an expanded chelate's group, besides the one bonded to the metal already (`f`), that
 * give the metal the rest of its lone pairs, as its name's drawing bonds them (moreDonors: the same
 * elements, each as many bonds from the others as in the drawing, each able to give a pair), so a
 * non-binding ether O (Xantphos, SEGPHOS, DIOP) never gets one. None for a chelate with more than
 * one X (salen, whose phenolate O would need its H taken off), a carbon donor (a PCP pincer's aryl
 * C) or a π ligand: left as before, bonded by the one atom.
 */
function chelateDonors(label: string, raw: RawMol, f: number, ids: number[]): number[] {
  const lib = ligandByAbbr(label);
  const how = lib && !lib.hapto && lib.x <= 1 && lib.l + lib.x > 1 ? ligandBonding(label) : null;
  if (!how) return [];
  const adj = raw.atoms.map((): number[] => []);
  for (const [u, v] of raw.bonds) if (ids[u] >= 0 && ids[v] >= 0 && u !== v) { adj[u].push(v); adj[v].push(u); }
  const sum = (i: number) => raw.bonds.reduce((t, [u, v, o]) => t + (u === i || v === i ? (o === 9 ? 0 : o === 4 ? 1.5 : o) : 0), 0);
  const z = (i: number) => elementNumber(raw.atoms[i].sym) ?? 0;
  // (when the label joins the metal by its X site, a shared bond (the * of the molblock) that takes
  // the atom to its lowest valence, the NTs of TsDPEN, the other donors are L ones and may keep their
  // H: the NH2 of TsDPEN; a dative arrow has no *, and its atom gives a lone pair, so stays L)
  const joined = raw.bonds.some(([u, v]) => (u === f && isDummy(raw.atoms[v].sym)) || (v === f && isDummy(raw.atoms[u].sym)));
  const low = lowestValence(z(f), raw.atoms[f].chg);
  const x = lib!.x && joined && !raw.atoms[f].chg && low !== undefined && hasImplicitH(z(f)) && Math.abs(sum(f) - low) < 1e-6 ? lib!.x - 1 : lib!.x;
  return moreDonors(how, adj, f, z, (i) => ids[i] >= 0 && givesLonePair(z(i), raw.atoms[i].chg, sum(i), x)) ?? [];
}

/** `n` directions (radians) spread round an atom away from the bonds it has (`taken`, radians). */
function freeAngles(taken: number[], n: number): number[] {
  const total = n + taken.length;
  const base = taken.length ? taken[0] : 0;
  const slots = Array.from({ length: total }, (_, k) => base + (2 * Math.PI * k) / total);
  const off = (u: number, v: number) => { const d = Math.abs(((u - v) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI); return d; };
  // each bond takes the slot nearest it; the hydrogens the rest
  for (const t of taken) {
    let best = 0;
    slots.forEach((sl, k) => { if (off(sl, t) < off(slots[best], t)) best = k; });
    slots.splice(best, 1);
  }
  return slots.slice(0, n);
}

/** Usual number of bonds for the head atom of a label with more than one bond (PPh2 in a chelate). */
const VALENCE: Record<number, number> = { 5: 3, 6: 4, 7: 3, 13: 3, 14: 4, 15: 3, 16: 2, 32: 4, 33: 3, 50: 4, 51: 3 };

/** The further numbers of bonds a heavier head atom makes: a sulfoxide's or sulfone's S (4, 6), a phosphine oxide's P (5). */
const HIGHER_VALENCES: Record<number, readonly number[]> = { 15: [5], 16: [4, 6], 33: [5], 34: [4, 6], 51: [5] };

/** Whether a dative bond leaves a label with other bonds from an atom but its first, the N of Me2NCH2 or the O of CHOH, where drawing it out would put it (arrowStart). */
const arrowFromLater = (doc: Doc, a: Atom): boolean => {
  const bonds = (doc.adj.get(a.id) ?? []).map((bid) => doc.bonds.get(bid)!), others = bonds.some((b) => !outsideValence(b));
  return bonds.some((b) => b.a1 === a.id && (others || (!b.beginAttach && isOxideBond(doc, b))) && arrowStart(doc, b) > 0);
};

/**
 * SMILES for a label with two or more bonds that stands for one atom with groups on it (PPh2 on
 * a metal and a ring, SiMe2 in a bridge, NMe2, the PdCl2 between two phosphines): all its bonds
 * stay on that atom. Null for
 * anything else (a chain such as CH2CH2, whose bonds belong to different atoms).
 */
export function inPlaceSmiles(doc: Doc, drawn: Atom): string | null {
  const a = labelOnMetal(doc, drawn);
  const deg = doc.degree(a.id);
  // (nor an ion of two atoms on a metal with a hydrogen bond or an ionic contact beside it, S2 with a 2−: its atoms with no hydrogens are only written for one bond)
  if (!a.label || deg < 2 || ionOnMetal(doc, drawn)) return null;
  // (nor one whose lines to metals meet two atoms of it, a bridging CN)
  if (metalEnds(doc, a.id).size) return null;
  // (nor N2 or O2, whose two atoms have a bond each or give a metal each a pair, nor a group with a bond at each
  // end, CH2CH2 or CONH: its atoms don't all go round one; labelBridge)
  if (!a.group && (diatomicOrder(a.label) || labelBridge(doc, a))) return null;
  // (nor one a dative bond leaves from an atom but its first)
  if (arrowFromLater(doc, a)) return null;
  const own = valenceOfBonds((doc.adj.get(a.id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b)).map((b) => b.order));
  // (a double bond to it takes two of its valence: COPh on one and a single bond is C(OPh))
  const taken = a.group ? deg : Math.max(deg, own);
  const smi = labelSmiles(a, taken);
  // (nor one drawn as more than one molecule, a side-on ligand left free beside its metal (cod): its
  // free atoms would be placed on the head, review)
  if (smi?.includes('.')) return null;
  // (a contracted label is read by the group it keeps, as labelSmiles reads it, not by its text)
  const g = smi ? atomLabelGraph(a, taken) : null;
  if (!smi || !g || g.atoms.length < 2 || g.atoms.some((x) => x.dummy)) return null;
  // (nor one whose charge would be on another atom without a contact or dative bond to it, as its file is read: AlCl2−, CF2+)
  const file = own < taken && !a.group && labelCharge(a.label) ? atomLabelGraph(a, own) : g;
  if (file?.atoms.some((x, i) => x.charge !== g.atoms[i]?.charge)) return null;
  const head = g.atoms[0];
  const sym = SYMBOLS[head.z];
  if (!sym) return null;
  if (!a.group && !a.label.startsWith(sym)) return null;
  // (one with hydrogens on that atom, CHOH or CHMe, only where they are those it has with these bonds: a drawing doesn't say others)
  if (!a.group && a.label[sym.length] === 'H') {
    const written = Number(/^H(\d*)/.exec(a.label.slice(sym.length))![1] || 1), bound = valenceOfBonds(g.bonds.filter((b) => b.a === 0 || b.b === 0).map((b) => b.order)) + own;
    if ((doc.adj.get(a.id) ?? []).some((bid) => otherIsMetal(doc, doc.bonds.get(bid)!, a.id)) || implicitHydrogens(head.z, bound, a.charge, radicalElectrons(a.radical)) !== written || labelOverValent(a.label, own).length) return null;
  }
  // (nor one whose mass number is a later atom's, the ¹⁸O of CHOH or the ¹⁸F of CF+: it would be lost)
  if (!a.group && a.isotope && !labelMarksGoTo(a.z, head.z, a.label, a.isotope)) return null;
  // (nor one whose typed charge is on a later atom that would get a hydrogen the label doesn't write, or has no room: the F⁺ of CF2+)
  if (!a.group && g.atoms.some((x, i) => {
    if (!i || !x.charge) return false;
    const bonds = valenceOfBonds(g.bonds.filter((b) => b.a === i || b.b === i).map((b) => b.order), x.z) + (x.hCount ?? 0), most = maxValence(x.z, x.charge);
    return (most !== undefined && bonds > most) || ([9, 17, 35, 53].includes(x.z) && x.charge > 0 && bonds < 2) || implicitHydrogens(x.z, bonds, x.charge) > 0;
  })) return null;
  // (nor one whose bonds meet other atoms of it, by the label characters they meet: ChemDraw's
  // BeginAttach and EndAttach, which the molfile writer follows; F–CH2CH2–Cl has F and Cl on
  // different carbons, whether or not the label keeps a group from its file)
  // (only where the label's group is its text read as written, as the writer asks: a kept group
  // that differs, C(C)C for CH2CH2, has every bond on its first atom)
  if (!a.group || readAsWritten(labelGraph(a.label, own), g)) for (const bid of doc.adj.get(a.id) ?? []) {
    const b = doc.bonds.get(bid)!;
    const at = b.a1 === a.id ? b.beginAttach : b.a2 === a.id ? b.endAttach : undefined;
    const j = at ? labelJoinAt(a.label, own, at, joinValence(b), otherIsMetal(doc, b, a.id), a.group ? g : null) : null;
    if (j && (j.gives || (j.k !== null && j.k !== 0))) return null;
  }
  // a bond to a metal is a dative one, not counted against the atom's valence, nor is a dative,
  // hydrogen or ionic bond; the others count by their order (a =N– bridge is three, not two)
  const outside = (doc.adj.get(a.id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => {
    const o = doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1);
    return !outsideValence(b) && !(o && isMetalAtom(o));
  }).map((b) => b.order);
  const inside = g.bonds.filter((b) => b.a === 0 || b.b === 0).map((b) => b.order);
  // (a charge typed in the label, the C⁺ of CF+: only on an atom with the bonds its charge leaves it, three for a carbocation or a
  // carbanion and four for an ammonium, or the atom would be drawn with hydrogens the label doesn't have)
  if (head.charge) {
    const bonds = valenceOfBonds([...inside, ...outside], head.z) + (head.hCount ?? 0);
    const most = maxValence(head.z, head.charge), metal = (doc.adj.get(a.id) ?? []).some((bid) => otherIsMetal(doc, doc.bonds.get(bid)!, a.id));
    return !a.group && !metal && !isMetal(head.z) && most !== undefined && bonds + radicalElectrons(a.radical) <= most && !implicitHydrogens(head.z, bonds, head.charge, radicalElectrons(a.radical)) ? smi : null;
  }
  // (a transition metal, zinc or magnesium has no one number of bonds to keep to)
  if (VALENCE[head.z] === undefined && isMetal(head.z)) return smi;
  const total = valenceOfBonds([...inside, ...outside], head.z);
  // (a higher one only when it is met exactly: a total between two would draw a hydrogen the label doesn't have)
  return total <= (VALENCE[head.z] ?? 0) || HIGHER_VALENCES[head.z]?.includes(total) ? smi : null;
}

/**
 * How crowded the atoms of two groups are, those nearer than `room` counted by how much, in bond lengths of `L`. Each two sets of places are
 * compared once, and for large groups each atom only with those near it.
 */
function crowding(room: number, L: number): (p: Vec[], q: Vec[]) => number {
  const known = new Map<Vec[], Map<Vec[], number>>(), grids = new Map<Vec[], Map<string, number[]>>();
  const cell = (v: number) => Math.floor(v / room);
  const gridOf = (q: Vec[]): Map<string, number[]> => {
    let g = grids.get(q);
    if (g) return g;
    grids.set(q, g = new Map());
    q.forEach((v, i) => { const k = `${cell(v.x)},${cell(v.y)}`, at = g.get(k); if (at) at.push(i); else g.set(k, [i]); });
    return g;
  };
  const work = (p: Vec[], q: Vec[]): number => {
    let c = 0;
    const count = (u: Vec, v: Vec) => { const r = dist(u, v); if (r < room) c += ((room - r) / L) ** 2; };
    if (p.length * q.length < 400 || !(room > 0)) { for (const u of p) for (const v of q) count(u, v); return c; }
    const grid = gridOf(q);
    for (const u of p) {
      const x = cell(u.x), y = cell(u.y), near: number[] = [];
      // (by steps from it: past 2^53 a cell's number plus one is itself, for a label far smaller than its place in the drawing, and each cell is looked in once)
      const cells = new Set([-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => `${x + i},${y + j}`)));
      for (const at of cells) for (const k of grid.get(at) ?? []) near.push(k);
      for (const k of near.sort((a, b) => a - b)) count(u, q[k]);
    }
    return c;
  };
  return (p, q) => {
    let of = known.get(p);
    if (!of) known.set(p, of = new Map());
    let c = of.get(q);
    if (c === undefined) of.set(q, c = work(p, q));
    return c;
  };
}

/**
 * Draw out a label with several bonds (PPh2 in BINAP) where it is: the label's atom becomes its
 * head atom (P), keeping all its bonds, and the groups on it go into the room round it. The
 * molfile is laid out from the label's SMILES, its first atom the head. Call inside an edit.
 */
export function expandInPlace(doc: Doc, labelId: number, molblock: string): number[] {
  const a = labelOnMetal(doc, doc.atoms.get(labelId)!);
  const raw = readMolblock(molblock);
  if (!raw.atoms.some((x) => !isDummy(x.sym))) return [];
  const crossed = givesEZ(a, doc.degree(a.id));
  const L = doc.style.bondLength * (a.s ?? 1);
  let sum = 0, n = 0;
  for (const [i, j] of raw.bonds) { sum += Math.hypot(raw.atoms[i].x - raw.atoms[j].x, raw.atoms[i].y - raw.atoms[j].y); n++; }
  const k = n ? L / (sum / n) : L;
  const o = raw.atoms[0];
  // the groups on the head atom: the parts left when it is taken away (two phenyls for PPh2)
  const part = raw.atoms.map(() => -1);
  const adj = raw.atoms.map(() => [] as number[]);
  for (const [i, j] of raw.bonds) { adj[i].push(j); adj[j].push(i); }
  const groups: { atoms: number[]; dir: number }[] = [];
  for (const s0 of adj[0]) {
    if (part[s0] >= 0) continue;
    const g = groups.length, atoms: number[] = [];
    const stack = [s0];
    part[s0] = g;
    while (stack.length) {
      const x = stack.pop()!;
      atoms.push(x);
      for (const y of adj[x]) if (y !== 0 && part[y] < 0) { part[y] = g; stack.push(y); }
    }
    // the way the group points from the head atom, in the layout
    const firsts = adj[0].filter((x) => part[x] === g);
    const dx = firsts.reduce((t, x) => t + raw.atoms[x].x - o.x, 0), dy = firsts.reduce((t, x) => t + raw.atoms[x].y - o.y, 0);
    groups.push({ atoms, dir: Math.atan2(dy, dx) });
  }
  // Each group turned to point its own way into the room round the atom: the angles chosen all
  // together, spread as evenly as they can be among the bonds the atom has already, and clear
  // of the atoms round it; each group flipped whichever way is less crowded.
  const pts: Vec[] = raw.atoms.map(() => ({ x: a.x, y: a.y }));
  const taken = (doc.adj.get(a.id) ?? []).map((bid) => { const b = doc.bonds.get(bid)!; const q = doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!; return angleOf({ x: q.x - a.x, y: q.y - a.y }); });
  const gap = (u: number, v: number) => { const d = Math.abs(u - v) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d); };
  const ideal = (2 * Math.PI) / (taken.length + groups.length);
  const crowdR = L * 1.5;
  const step = groups.length > 2 ? 15 : 5;
  let angles = Array.from({ length: 360 / step }, (_, d) => d * step * DEG);
  // (a wedge from the label says the R or S of its one group, the OH of CHOH, by the side of the bonds it is on, which stays: between the same two
  // bonds as in a file of the label.)
  const unkept = groups.length === 1 ? extraMarks(doc, a.id, elementNumber(o.sym) ?? 0) : [];
  const sided = groups.length === 1 && doc.degree(a.id) > 1 ? sideBonds(doc, a.id).filter((bid) => !unkept.includes(bid) && wedgeEnd(doc, doc.bonds.get(bid)!)?.at === a.id) : [];
  if (sided.length) {
    const side = groupSide(doc, a.id);
    if (side) {
      const round = (t: number): number => ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), way = angleOf({ x: side.x, y: -side.y });
      const lines = sideBonds(doc, a.id).map((bid) => { const b = doc.bonds.get(bid)!, q = doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!; return round(angleOf({ x: q.x - a.x, y: q.y - a.y }) - way); });
      // (the angle from the group to the next line on either side of it: less than half a turn where there are two, or the wedge is read the other way round)
      const next = Math.min(...lines), last = 2 * Math.PI - Math.max(...lines), most = lines.length === 2 ? Math.PI - 0.05 : Infinity;
      const free = angles.filter((t) => { const u = round(t - way), off = u > Math.PI ? u - 2 * Math.PI : u; return off < next && -off < last && next - off < most && last + off < most; });
      angles = free.length ? free : [way];
    }
  }
  // (`reach`: how much longer than usual the bonds to groups of more than three atoms are drawn)
  const placed = (reach: number): { at: Vec[]; flipped: boolean }[] => {
    // per group and angle: where its atoms go (the less crowded flip) and how crowded that is
    const options = groups.map((g) => angles.map((ang) => {
      let best: Vec[] = [], crowd = Infinity, flipped = false;
      for (const mirror of [false, true]) {
        const turn = ang - (mirror ? -g.dir : g.dir);
        const c = Math.cos(turn), s = Math.sin(turn);
        const at = g.atoms.map((i): Vec => {
          const x = raw.atoms[i].x - o.x, y = (mirror ? -1 : 1) * (raw.atoms[i].y - o.y);
          const out = g.atoms.length > 3 ? reach : 0;
          return { x: a.x + k * (x * c - y * s) + out * Math.cos(ang), y: a.y + k * (x * s + y * c) + out * Math.sin(ang) };
        });
        let sc = 0;
        // (a labelled atom, Cl or another group's label, takes up more room)
        for (const p of at) for (const q of doc.atomsNear(p, crowdR)) if (q.id !== a.id) sc += ((crowdR - dist(q, p)) / L) ** 2 * (q.label || q.z !== 6 ? 2 : 1);
        for (const t of taken) sc += Math.max(0, (ideal - gap(ang, t)) / ideal) ** 2 * 10;
        if (sc < crowd) { crowd = sc; best = at; flipped = mirror; }
      }
      return { at: best, crowd, flipped };
    }));
    const between = crowding(crowdR, L);
    let pick: number[] = groups.map(() => 0), pickScore = Infinity;
    const choose = (g: number, chosen: number[], sc: number) => {
      if (sc >= pickScore) return;
      if (g === groups.length) { pick = [...chosen]; pickScore = sc; return; }
      angles.forEach((ang, ai) => {
        const opt = options[g][ai];
        let s2 = sc + opt.crowd;
        for (let h = 0; h < g; h++) {
          s2 += Math.max(0, (ideal - gap(ang, angles[chosen[h]])) / ideal) ** 2 * 10;
          s2 += between(opt.at, options[h][chosen[h]].at);
        }
        chosen.push(ai);
        choose(g + 1, chosen, s2);
        chosen.pop();
      });
    };
    // (a metal with more than three ligands, WCl4: every way of turning them all would be too many to
    // try, so each in turn takes its best place among the others', until none moves)
    if (groups.length <= 3) choose(0, [], 0);
    else {
      const chosen = groups.map(() => -1);
      const cost = (g: number, ai: number) => chosen.reduce((s2, aj, h) => (h === g || aj < 0 ? s2
        : s2 + Math.max(0, (ideal - gap(angles[ai], angles[aj])) / ideal) ** 2 * 10 + between(options[g][ai].at, options[h][aj].at)), options[g][ai].crowd);
      for (let round = 0, moved = true; moved && round < 10; round++) {
        moved = false;
        groups.forEach((_, g) => {
          let to = Math.max(0, chosen[g]);
          angles.forEach((_a, ai) => { if (cost(g, ai) < cost(g, to) - 1e-9) to = ai; });
          if (to !== chosen[g]) { chosen[g] = to; moved = true; }
        });
      }
      pick = chosen;
    }
    return groups.map((_, gi) => options[gi][pick[gi]]);
  };
  // (bulky ligands on a metal, the three PPh3 of RuCl2(PPh3)3, don't all fit round it at the usual bond
  // length: their bonds are drawn longer, a step at a time, until no two atoms are on each other)
  let where = placed(0);
  // (more than 8 groups are no real metal's: left as placed, so a long made-up label takes no longer)
  if (groups.length <= 8 && isMetal(elementNumber(o.sym) ?? 0) && groups.some((g) => g.atoms.length > 3)) {
    const room = (w: { at: Vec[] }[]): number => {
      let r = Infinity;
      w.forEach(({ at }, g) => at.forEach((p) => {
        for (const q of doc.atomsNear(p, L)) if (q.id !== a.id) r = Math.min(r, dist(p, q));
        for (let h = 0; h < g; h++) for (const q of w[h].at) r = Math.min(r, dist(p, q));
      }));
      return r;
    };
    let had = room(where);
    for (let n2 = 1; n2 <= 10 && had < L * 0.6; n2++) {
      const w = placed(n2 * L * 0.5), r = room(w);
      if (r > had) { where = w; had = r; }
    }
  }
  groups.forEach((g, gi) => g.atoms.forEach((i, m) => { pts[i] = where[gi].at[m]; }));
  const best = pts;
  // (of two wedges that say the same, or that contradict each other, a file of the label keeps one or none: with the group drawn they would be read otherwise)
  plainWedges(doc, a.id, unkept);
  const extra = a.s && a.s !== 1 ? { s: a.s } : {};
  const colour = a.color ? { color: a.color } : {};
  const head = elementNumber(o.sym) ?? 6;
  // the label's own charge (kept apart from its text) stays on the head atom, or a negative one goes
  // where the molfile writer puts it (review F398)
  const outside = valenceOfBonds((doc.adj.get(a.id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b)).map((b) => b.order));
  // (none to add where the molfile has it already)
  const q = writtenIn(a, raw) ? 0 : a.charge ?? 0;
  const site = labelChargeOnRing(doc, a) ? { at: 0, dropH: -1 } : labelChargeSite(raw, 0, q, -1, outside);
  // (the label's own isotope and radical, its first atom's, stay when the molfile gives that atom
  // none and it is the drawn atom's element, as the molfile writer puts them; otherwise they go: HN
  // drawn out from a deuterium is no ²H-nitrogen. A contracted group's atom drops its isotope on any
  // change that doesn't name one, so it is always named here.)
  // (or its heavy atom's, where the label was typed hydrogen first: HC on a ¹³C)
  const text = a.group ? null : a.label;
  doc.updateAtom(a.id, {
    z: head, label: null, charge: o.chg + (site.at === 0 ? q : 0),
    isotope: o.iso ? o.iso : a.isotope && labelMarksGoTo(a.z, head, text, a.isotope) ? a.isotope : 0,
    ...(a.radical && !labelMarksGoTo(a.z, head, text, 'radical') ? { radical: undefined } : {}),
  });
  // (the label's characters are gone: its bonds keep no attach character at its end; the other end's stays)
  for (const bid of doc.adj.get(a.id) ?? []) {
    const b = doc.bonds.get(bid)!;
    if (b.a1 === a.id && b.beginAttach !== undefined) doc.updateBond(bid, { beginAttach: undefined });
    if (b.a2 === a.id && b.endAttach !== undefined) doc.updateBond(bid, { endAttach: undefined });
  }
  const ids: number[] = [a.id];
  raw.atoms.forEach((p, i) => {
    if (i === 0) return;
    if (i === site.dropH) { ids.push(-1); return; }
    const z = elementNumber(p.sym);
    const charge = p.chg + (i === site.at ? q : 0);
    ids.push(doc.addAtom(best[i].x, best[i].y, z ?? 6, { ...extra, charge, label: z === undefined ? p.sym : null, ...(p.iso ? { isotope: p.iso } : {}), ...colour }).id);
  });
  // (a wedge inside a group as the engine drew it, swapped when that group is placed mirrored; one
  // from the head atom is dropped, as the head's other bonds are the drawing's, not the engine's)
  const groupOf = new Map<number, number>();
  groups.forEach((g, gi) => g.atoms.forEach((i) => groupOf.set(i, gi)));
  for (const [i, j, ord, st] of raw.bonds) {
    if (ids[i] < 0 || ids[j] < 0) continue;
    const gi = groupOf.get(i);
    const mirror = gi !== undefined && where[gi].flipped;
    const display: BondDisplay = st === 3 ? (crossed ? 'wavy' : 'solid') : i === 0 || !st ? 'solid' : (st === 1) !== mirror ? 'wedge' : 'hashWedge';
    // (a coordination bond, type 9: the dative arrow from its donor, as expandWithMolblock draws it)
    if (ord === 9) { doc.addBond(ids[i], ids[j], 1, 'dative', { ...extra, display: 'dative' }); continue; }
    doc.addBond(ids[i], ids[j], ord === 4 ? 1.5 : ord, display, extra);
  }
  // An element with no rule for its hydrogens here (Al, Ga, Zn) gets the ones the engine states
  // drawn as atoms, as a label with one bond does (expandWithMolblock): for the head atom, its
  // stated valence less its bonds inside the label (the engine saw none of the drawing's bonds)
  raw.atoms.forEach((p, i) => {
    const z = elementNumber(p.sym);
    if (ids[i] < 0 || z === undefined || z === 1 || hasImplicitH(z) || !p.val) return;
    const used = raw.bonds.filter(([u, v]) => u === i || v === i).reduce((t, [, v, o]) => t + (o === 9 ? (v === i ? 1 : 0) : o === 4 ? 1.5 : o), 0);
    const h = Math.round(p.val - used);
    if (h <= 0 || h > 9) return; // (nine at most: ReH9 2−)
    const at = doc.atoms.get(ids[i])!;
    const dirs = doc.neighbors(at.id).map((n) => angleOf({ x: n.x - at.x, y: n.y - at.y }));
    // (atoms close by with no bond to it take a direction too, as expandWithMolblock does, so no
    // hydrogen is put on top of one)
    const bondedIds = new Set([at.id, ...doc.neighbors(at.id).map((n) => n.id)]);
    for (const o of doc.atomsNear(at, L * 1.2)) if (!bondedIds.has(o.id) && dist(o, at) > 1e-6) dirs.push(angleOf({ x: o.x - at.x, y: o.y - at.y }));
    for (const ang of freeAngles(dirs, h)) {
      const hAtom = doc.addAtom(at.x + L * Math.cos(ang), at.y + L * Math.sin(ang), 1, { ...extra, ...colour });
      doc.addBond(at.id, hAtom.id, 1, 'solid', extra);
      ids.push(hAtom.id);
    }
  });
  tookPlace(doc, a, ids.filter((id) => id >= 0));
  return ids;
}
