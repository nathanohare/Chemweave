// Stereochemistry as drawn: which bonds say "towards you" or "away from you" and at which atom,
// the R/S and E/Z labels the chemistry engine works out from a molfile, and where a label goes
// beside its atom or bond.
//
// The rules follow ChemDraw (checked by opening test files in ChemDraw 25): plain bold bonds
// count as wedges and plain hashed or dashed bonds as hashed wedges, and R groups and labels
// that can't be read rank above every real atom.

import { Doc, Bond, Atom, StereoInfo, PARTIAL, isOxideBond, isWedge, firstKey, joinValence, labelChargeOnRing, otherIsMetal, outsideValence, radicalElectrons, turnedOverWedge, type BondDisplay, type StereoLabel } from '../model';
import { elementNumber, hasImplicitH, implicitHydrogens } from './elements';
import { drawnAsSingle } from './aromatic';
import { groupText, labelBridge } from './diatomic-bridge';
import { axialTags } from './axial';
import { haworthEdges } from './haworth';
import { drawnAxes } from './axis-keep';
import { v2000Counts, v2000Lines } from './engine-guard';
import { v30Continued, v30Indent } from './reaction-io';
import { fitsV2000, molCoord, v30Lines } from './molfile-header';
import { Vec, Rect, norm, sub, len, lerp, distToSegment, inPolygon } from '../geom';
import { atomLabelGraph, kekulize as labelKekule, labelBonds, labelGraph, labelJoinAt, labelSpec, layoutLabel, labelLook, NICKNAMES, readAsWritten, type MiniGraph } from './labels';
import { labelIsotopeAtom, labelMarksGoTo, placeLabelCharge } from './label-own-marks';
import { labelCharge } from '../label-charge';
import { doubleBondGap, wedgeWidth } from '../style';
import { stereoLook } from './stereo-look';
import { NumberPlace, numberSlots, numberBox, numberSize, isMapNumber, mapBox, mapPad } from '../render/atom-marks';

export type StereoSense = 'up' | 'down' | 'either';

/**
 * What a bond says about stereochemistry: towards you (up), away (down), unknown (wavy), or nothing.
 * A wedge on a 1½ bond counts as on a single one: the molfile writer writes such a bond single,
 * wedge and all, where it can only be single (in no ring of 1½ bonds, or one with no Kekulé
 * structure; aromaticAsSingle), so the live R/S label, Flip Keeping Configuration and Clean Up
 * read it as the saved file does.
 */
export function stereoSense(b: Bond): StereoSense | null {
  if (b.order !== 1 && b.order !== 1.5) return null;
  switch (b.display) {
    // (a hollow wedge is read as a wedge: toward you)
    case 'wedge': case 'hollowWedge': case 'bold': return 'up';
    case 'hashWedge': case 'hash': case 'dash': return 'down';
    case 'wavy': case 'wavyWedge': return 'either';
    default: return null;
  }
}

/**
 * The atom a stereo bond describes, or null for an ordinary bond. A wedge describes the atom at
 * its narrow end (where it starts). Plain bold, hashed, dashed and wavy bonds have no narrow end, so,
 * as in ChemDraw, they describe whichever end can be a stereocentre: where the bond starts,
 * unless only the other end has three or more bonds. An end that has them only by the hydrogens drawn
 * on it gives way to one that has them without, so the bond says the same with them shown or hidden. An end with an
 * H-Dot has its configuration from the dot, so a bond that starts at another with three bonds is never taken for it.
 * A label between two bonds, CHMe or CH(OH)CH2, counts the groups its text writes, as it has them after Expand Label.
 */
export function stereoAnchor(doc: Doc, b: Bond): number | null {
  if (!stereoSense(b)) return null;
  if (isWedge(b.display)) return b.a1;
  const rank = (id: number) => centreRank(doc, id) || (labelledCentre(doc, id, b) ? 2 : 0);
  const start = rank(b.a1);
  return rank(b.a2) > start && !(start && doc.atoms.get(b.a2)?.hDot) ? b.a2 : b.a1;
}

/**
 * Whether the atom of a label between two bonds that `b` is joined to can be a stereocentre by the groups the text writes: the C of
 * CHMe or CH(OH)CH2 (its element, and the order of its bond there), not of CH2, CO or CMe2, nor the N of NMe. Two more groups on one atom, CMe(OH), have no sides in a label.
 */
function labelledCentre(doc: Doc, id: number, b: Bond): { g: MiniGraph; at: number; end: (bid: number) => number } | null {
  const a = doc.atoms.get(id)!, all = (doc.adj.get(id) ?? []).filter((bid) => { const d = doc.bonds.get(bid)!.display; return d !== 'hydrogen' && d !== 'ionic'; });
  // (nor is a dative bond, CHOH's to a metal, one of its two)
  const adj = all.filter((bid) => doc.bonds.get(bid)!.display !== 'dative');
  if (!a.label || adj.length !== 2) return null;
  const link = labelBridge(doc, a, undefined, false), g = link?.graph ?? atomLabelGraph(a, adj.reduce((t, bid) => t + doc.bonds.get(bid)!.order, 0));
  if (!g || g.atoms.length < 2) return null;
  const end = (bid: number) => (link && bid === link.second ? link.at ?? 0 : 0), at = end(b.id), atom = g.atoms[at];
  if (adj.length < all.length && atom.z !== 6) return null;
  const outside = adj.filter((bid) => end(bid) === at), inside = g.bonds.filter((x) => x.a === at || x.b === at).map((x) => ({ to: x.a === at ? x.b : x.a, order: x.order })).filter((x) => g.atoms[x.to].z !== 1 || !!g.atoms[x.to].iso);
  if (outside.length + inside.length < 3 || (outside.length > 1 && inside.length > 1) || !hasImplicitH(atom.z)) return null;
  if ((atom.z === 7 || atom.z === 8) && !atom.charge && !a.charge) return null;
  if (!PYRAMIDAL.has(atom.z) && (inside.some((x) => x.order !== 1) || outside.some((bid) => doc.bonds.get(bid)!.order !== 1))) return null;
  const said = inside.map((x) => groupText(g, at, x.to, x.order));
  return new Set(said).size === said.length ? { g, at, end } : null;
}

/** Which way a wedge, hash or bold bond goes at its stereocentre, and which atom that is; null for one that says neither up nor down. */
export function wedgeEnd(doc: Doc, b: Bond): { up: boolean; at: number } | null {
  const sense = stereoSense(b), at = sense === 'up' || sense === 'down' ? stereoAnchor(doc, b) : null;
  return at === null ? null : { up: sense === 'up', at };
}

/**
 * How far an atom's bonds make it a stereocentre: 0 fewer than three, 1 three or more only with the hydrogens
 * drawn on it (a CH2, CHO or NH) or with two of one isotope alike (CD3), 2 three or more besides. One
 * hydrogen counts on a phosphorus, sulfur and the like, which keep their shape (a P–H phosphine), and at the end of
 * an allene; a metal's hydrides are ligands like any other. Hydrogen and ionic bonds are not among its bonds.
 */
export function centreRank(doc: Doc, id: number): 0 | 1 | 2 {
  const joined = (x: number) => (doc.adj.get(x) ?? []).filter((bid) => { const d = doc.bonds.get(bid)!.display; return d !== 'hydrogen' && d !== 'ionic'; });
  const adj = joined(id), a = doc.atoms.get(id)!;
  if (adj.length < 3) return 0;
  if (!hasImplicitH(a.z)) return 2;
  // (a D or T typed in the atom's own label, CD or CHT, is one of its groups)
  let others = /^[A-Z][a-z]?H?[DT]$/.test(a.label ?? '') ? 1 : 0, h = 0, alike = false;
  const masses = new Set<number>();
  for (const bid of adj) {
    const b = doc.bonds.get(bid)!, o = b.a1 === id ? b.a2 : b.a1, n = doc.atoms.get(o)!;
    const typed = n.label === 'D' ? 2 : n.label === 'T' ? 3 : 0;
    const mass = typed || n.isotope || 0;
    if (!typed && (n.z !== 1 || (n.label && n.label !== 'H')) || n.charge || joined(o).length !== 1) others++;
    else if (!mass) h++;
    else if (masses.has(mass)) alike = true;
    else masses.add(mass);
  }
  if (h === 1 && (PYRAMIDAL.has(a.z) || endsAllene(doc, id))) others++;
  return others + masses.size >= 3 && !alike ? 2 : 1;
}
/** Elements whose three bonds and lone pair hold still: P, S, As, Se, Sb and Te. */
export const PYRAMIDAL: ReadonlySet<number> = new Set([15, 16, 33, 34, 51, 52]);
/** Whether an atom's double bond goes on to another at its far end, as an allene's. */
export const endsAllene = (doc: Doc, id: number): boolean => (doc.adj.get(id) ?? []).some((bid) => {
  const b = doc.bonds.get(bid)!, o = b.a1 === id ? b.a2 : b.a1;
  return b.order === 2 && (doc.adj.get(o) ?? []).some((x) => x !== bid && doc.bonds.get(x)!.order === 2);
});

/**
 * possibleStereocentres with the atoms of labels between two bonds that hold a third group, CHMe, CHOH or CH(OH)CH2 in a ring: asked
 * of a copy with those labels' atoms drawn out.
 */
export function stereocentresWithLabels(doc: Doc, atoms: Iterable<number>, axial = false): Set<number> {
  const ids = [...atoms], labelled = new Map<number, { g: MiniGraph; ats: Set<number>; end: (bid: number) => number }>();
  for (const id of ids) if (doc.atoms.get(id)?.label) for (const bid of doc.adj.get(id) ?? []) { const c = labelledCentre(doc, id, doc.bonds.get(bid)!); if (c) { const own = labelled.get(id); if (own) own.ats.add(c.at); else labelled.set(id, { g: c.g, ats: new Set([c.at]), end: c.end }); } }
  if (!labelled.size) return possibleStereocentres(doc, ids, axial);
  const copy = new Doc(), at = new Map<number, number>(), back = new Map<number, number>(), parts = new Map<number, number[]>();
  copy.edit('Copy', () => {
    for (const id of ids) {
      const { id: _id, x, y, z, ...rest } = doc.atoms.get(id)!, own = labelled.get(id);
      if (own) {
        const made = own.g.atoms.map((g, k) => copy.addAtom(x + k, y, g.dummy ? 6 : g.z, { charge: g.charge + (k ? 0 : rest.charge ?? 0), ...(g.iso ? { isotope: g.iso } : {}), ...(g.dummy ? { label: `${rest.label}/${k}` } : {}) }).id);
        for (const x of own.g.bonds) copy.addBond(made[x.a], made[x.b], x.order);
        parts.set(id, made);
        at.set(id, made[0]);
        for (const k of own.ats) back.set(made[k], id);
        continue;
      }
      const made = copy.addAtom(x, y, z, structuredClone(rest)).id;
      at.set(id, made);
      back.set(made, id);
    }
    for (const id of ids) for (const bid of doc.adj.get(id) ?? []) {
      const { id: _id, a1, a2, order, display, ...rest } = doc.bonds.get(bid)!;
      const place = (a: number): number => parts.get(a)?.[labelled.get(a)!.end(bid)] ?? at.get(a)!;
      if (a1 === id && at.has(a2)) copy.addBond(place(a1), place(a2), order, display, { ...rest, beginAttach: undefined, endAttach: undefined });
    }
  });
  return new Set([...possibleStereocentres(copy, copy.atoms.keys(), axial)].flatMap((id) => back.get(id) ?? []));
}

/** Whether a bond meets a stereocentre of stereocentresWithLabels at `at`: for a label between two bonds, that the atom of it this bond is on is one, the CH of CH(OH)CH2 and not its CH2. */
export function meetsCentre(doc: Doc, b: Bond, at: number): boolean {
  const joined = (doc.adj.get(at) ?? []).filter((bid) => !contactBond(doc.bonds.get(bid)!));
  return !doc.atoms.get(at)!.label || joined.length !== 2 || !!labelledCentre(doc, at, b);
}

/**
 * The atoms the chemistry engine can read a configuration for, from the structure's graph alone:
 * a tetrahedral atom (four single bonds, or three and one hydrogen; not a nitrogen, which inverts)
 * whose groups all differ, or whose two ring branches are alike (C1 and C4 of a
 * 1,4-disubstituted cyclohexane, a decalin's ring fusion) when another such atom shares its ring
 * or rings fused to it (not across one spiro atom), so the two make cis and trans (IUPAC 2013 recommendations, P-93.5.1). Groups are told
 * apart by refining each atom's element, label, charge, isotope, unpaired electrons, bonds and
 * hydrogens (drawn or not) by its neighbours' (Morgan's method, J. Chem. Doc. 1965, 5, 107), so a
 * methyl, the two branches of an adamantane bridgehead or quinuclidine's three arms count as alike. An atom labelled as one atom
 * with its hydrogens (CH, N+) is read as that atom, as the molfile writer exports it; abbreviations
 * are never centres. With `axial`, also the atoms at the ends of a chain of spiro rings whose
 * chirality is axial (3,9-dimethylspiro[5.5]undecane's C3 and C9), which hold no center each.
 */
export function possibleStereocentres(doc: Doc, atoms: Iterable<number>, axial = false): Set<number> {
  const ids = [...new Set(atoms)].filter((id) => doc.atoms.has(id) && !doc.atoms.get(id)!.multi);
  const index = new Map(ids.map((id, i) => [id, i]));
  const nb: [number, number][][] = ids.map(() => []);
  // (a sulfoxide or N-oxide drawn S→O is S⁺–O⁻, as the molfile writer has it: its donor and its oxygen)
  const oxides: [number, number][] = [];
  // (a 1½ bond that can only be single, in no aromatic ring, is one here, as in a saved file: stereoSense;
  // not those of a Cp ring on a metal, whose carbons are flat)
  const single = drawnAsSingle(doc, ids.flatMap((id) => (doc.adj.get(id) ?? []).filter((bid) => doc.bonds.get(bid)!.order === 1.5)));
  const valence = (id: number) => doc.valenceSum(id) - 0.5 * (doc.adj.get(id) ?? []).filter((bid) => single.has(bid) && !outsideValence(doc.bonds.get(bid)!)).length;
  ids.forEach((id, i) => {
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!;
      if (outsideValence(b)) { if (b.a1 === id && index.has(b.a2) && isOxideBond(doc, b)) oxides.push([i, index.get(b.a2)!]); continue; }
      const j = index.get(b.a1 === id ? b.a2 : b.a1);
      if (j !== undefined) nb[i].push([j, single.has(bid) ? 1 : b.order]);
    }
  });
  for (const [i, j] of oxides) { nb[i].push([j, 1]); nb[j].push([i, 1]); }
  // Each atom as the engine reads it: a label that is one atom with its hydrogens (CH, C, N+, SiH,
  // CHD, CD) is that atom, as the writer exports it, its hydrogens kept with their mass numbers (H,
  // D and T are different groups) and the atom's own mass number (a D label is ²H, a ¹³C set on a CH
  // label is ¹³C); any other label (an abbreviation) is never a centre.
  const read = ids.map((id, i) => {
    const a = doc.atoms.get(id)!;
    // (counted as the drawing counts them: a pyrrole N between two aromatic bonds has its H; a
    // damaged file's fractional or huge charge rounded and bounded, not a RangeError on save, #321 on #1148)
    if (!a.label) return { z: a.z, charge: a.charge ?? 0, iso: a.isotope ?? 0, rad: radicalElectrons(a), hIso: Array<number>(Math.min(8, Math.max(0, Math.round(implicitHydrogens(a.z, valence(id), a.charge ?? 0)) || 0))).fill(0), label: '' };
    const g = atomLabelGraph(a, nb[i].length);
    const head = g?.atoms[0];
    const hydrogens = g ? g.atoms.slice(1) : [];
    // (one atom and the hydrogens bonded to it, nothing else: CHD, not CH2OH)
    const oneAtom = !!head && !head.dummy && hydrogens.every((h) => h.z === 1 && !h.dummy && !h.charge)
      && g!.bonds.length === hydrogens.length && g!.bonds.every((b) => b.order === 1 && (b.a === 0 || b.b === 0));
    // (two groups contracted to one name but kept as different ones are different)
    const another = a.group && a.group !== NICKNAMES[a.label] && (!g || /[@/\\]/.test(a.group) || !readAsWritten(labelGraph(a.label, nb[i].length), g));
    if (!oneAtom) return { z: a.z, charge: a.charge ?? 0, iso: a.isotope ?? 0, rad: radicalElectrons(a), hIso: null, label: another ? `${a.label}\n${a.group}` : a.label };
    // (the atom's own charge beside a label that writes it too, NH3+, is that same charge)
    const charge = (head!.charge ?? 0) + (labelCharge(a.label) ? 0 : a.charge ?? 0);
    const text = a.group ? null : a.label;
    const isoGoes = labelMarksGoTo(a.z, head!.z, text, a.isotope), radGoes = labelMarksGoTo(a.z, head!.z, text, 'radical');
    const own = head!.hCount ?? Math.max(0, implicitHydrogens(head!.z, valence(id) + hydrogens.length, charge));
    // (a typed count no atom can hold, CH4294967296: read as the label it is, not as that many hydrogens)
    if (!Number.isSafeInteger(own) || own > 8) return { z: a.z, charge: a.charge ?? 0, iso: a.isotope ?? 0, rad: radicalElectrons(a), hIso: null, label: a.label };
    // (fewer hydrogens typed than the valence rule gives, CH2 at a chain's end, are unpaired electrons, as
    // the molfile writer says with the atom's valence, so it is like the radical drawn out)
    const missing = head!.hCount === undefined ? 0 : Math.max(0, implicitHydrogens(head!.z, valence(id) + hydrogens.length, charge) - own);
    return { z: head!.z, charge, iso: head!.iso || (isoGoes && a.isotope) || 0, rad: (radGoes ? radicalElectrons(a) : 0) + missing, hIso: [...Array<number>(own).fill(0), ...hydrogens.map((h) => h.iso ?? 0)].sort(), label: '' };
  });
  // (the hydrogens of each atom as one count, -1 for an abbreviation)
  const hs = read.map((r) => r.hIso?.length ?? -1);
  // An abbreviation hanging off by one bond (Et, Ph, OMe, CO2Me) is told from other groups by what
  // it stands for, not its text: its atoms are added after the drawn ones, its first atom in its
  // place, so Et and a drawn CH2CH3 (or Ph and a drawn phenyl) on one carbon count as alike. Its
  // own atom is still never a centre (hs stays -1). One with an R group in it (OR, CO2R), or whose
  // bond meets another of its characters, is told by its text as before.
  const nodes: { z: number; label: string; charge: number; iso: number; rad: number; hIso: number[] | null }[] = [...read];
  ids.forEach((id, i) => {
    if (!read[i].label) return;
    const a = doc.atoms.get(id)!;
    const open = openedLabel(doc, id, (n) => index.has(n)), plain = !a.charge && !a.isotope && !a.radical && !labelCharge(a.label!);
    // (one whose bond meets a later atom is read from that atom: CH3O joined by its O is OMe. Not with a mark of its own, which goes by the first)
    const g = open && (!open.k ? open.g : plain ? startingAt(open.g, open.k) : null);
    if (!g) {
      // (one label joined by its N and by its C, –NHCH3 and –CH2NH2 both typed NH2CH2, is two groups)
      const k = open ? open.k : laterJoin(doc, a);
      if (k) nodes[i] = { ...read[i], label: `${read[i].label}\n${k}` };
      return;
    }
    // (a phenyl written with 1.5 bonds made alternating, as a drawn one is)
    const bonds = labelKekule(g);
    const ext = nb[i][0][1];
    const used = g.atoms.map((_, k) => (k === 0 ? ext : 0));
    for (const b of bonds) { used[b.a] += b.order; used[b.b] += b.order; }
    // (the label's own charge, mass number and unpaired electrons on the atoms the molfile writer
    // and Expand Label give them to; the hydrogens counted with that charge)
    const own = g.atoms.map((m) => ({ ...m }));
    const site = placeLabelCharge(a.label!, own, used, a.charge ?? 0, labelChargeOnRing(doc, a) ? 0 : undefined, bonds);
    // (a charged first atom's hydrogens, NHMe with a +, are the valence rule's, as Expand Label
    // draws them, not the text's; an abbreviation's SMILES fixes its own)
    const fixed = !!(a.group || NICKNAMES[a.label!]);
    if (site === 0 && !fixed) own[0].hCount = undefined;
    const text = a.group ? null : a.label;
    // (or the ¹⁸O of a CH2OH read from a file, on its O)
    const isoAt = text ? labelIsotopeAtom(text, a.z, own.map((m) => m.z), a.isotope) : labelMarksGoTo(a.z, own[0].z) ? 0 : -1, radGoes = labelMarksGoTo(a.z, own[0].z, text, 'radical');
    const base = nodes.length;
    const at = (k: number) => (k === 0 ? i : base + k - 1);
    own.forEach((m, k) => {
      const rad = k === 0 && radGoes ? radicalElectrons(a) : 0;
      const rule = Math.max(0, Math.round(implicitHydrogens(m.z, Math.ceil(used[k] - 1e-6), m.charge ?? 0, rad)) || 0);
      const h = m.hCount ?? rule;
      // (hydrogens an abbreviation's SMILES leaves out, [CH2] with one bond, are unpaired electrons)
      const node = { z: m.z, label: '', charge: m.charge ?? 0, iso: m.iso || (k === isoAt && a.isotope) || 0, rad: rad + (fixed ? Math.max(0, rule - h) : 0), hIso: Array<number>(Math.min(8, h)).fill(0) };
      if (k === 0) nodes[i] = node; else { nodes.push(node); nb.push([]); }
    });
    for (const b of bonds) { nb[at(b.a)].push([at(b.b), b.order]); nb[at(b.b)].push([at(b.a), b.order]); }
  });
  // A nitrogen drawn with five bonds, N(=O)=O or N=N≡N, is the N⁺ and O⁻ or N⁻ it stands for, as an NO2 or N3 label has it: one
  // N=O made a single bond, or the N≡N a double one, with the charges on its ends (either O: the two are alike).
  const ends = (i: number, z: number, order: number, charge: number) => nb[i].filter(([j, o]) => o === order && nodes[j].z === z && nodes[j].charge === charge && !nodes[j].label && nb[j].length === 1);
  const setOrder = (i: number, to: [number, number], o: number) => { to[1] = nb[to[0]].find(([k]) => k === i)![1] = o; };
  const setCharge = (i: number, q: number) => { for (const x of new Set([read[i], nodes[i]])) if (x) x.charge = q; };
  nodes.forEach((n, i) => {
    if (n.z !== 7 || n.label) return;
    // (drawn with the charges the other way, N(–O⁻)=¹⁸O and N⁻–N⁺≡N: the same group in its other resonance form)
    if (n.charge === 1) {
      const [minus] = ends(i, 8, 1, -1), [oxo] = ends(i, 8, 2, 0), [last] = ends(i, 7, 3, 0);
      if (minus && oxo && nodes[oxo[0]].iso < nodes[minus[0]].iso) { setOrder(i, minus, 2); setOrder(i, oxo, 1); setCharge(minus[0], 0); setCharge(oxo[0], -1); }
      const first = last && nb[i].length === 2 ? nb[i].find((x) => x !== last && x[1] === 1 && nodes[x[0]].z === 7 && nodes[x[0]].charge === -1 && !nodes[x[0]].label) : undefined;
      if (first) { setOrder(i, first, 2); setOrder(i, last, 2); setCharge(first[0], 0); setCharge(last[0], -1); }
      return;
    }
    if (n.charge || nb[i].reduce((t, [, o]) => t + o, n.hIso?.length ?? 0) !== 5) return;
    // (the lighter of two, whichever was drawn first)
    const [oxo] = ends(i, 8, 2, 0).sort(([j], [k]) => nodes[j].iso - nodes[k].iso), to = oxo ?? ends(i, 7, 3, 0)[0];
    if (!to) return;
    setOrder(i, to, to[1] - 1);
    setCharge(i, 1);
    setCharge(to[0], -1);
  });
  // (after their hydrogens, which are those of the uncharged atoms with the arrow left out)
  for (const [i, j] of oxides) for (const [k, q] of [[i, 1], [j, -1]]) for (const n of new Set([read[k], nodes[k]])) n.charge += q;
  // A hydrogen drawn as an atom of its own on one ordinary bond (or a D in a label, OCD3) is one of
  // its neighbour's hydrogens, with its mass number, so CH2CH3 drawn with some of its H is Et. One on
  // a label told by its text stays a neighbour of it.
  const loneH = nodes.map((n, i) => n.z === 1 && !n.label && !n.charge && !n.rad && n.hIso?.length === 0
    && nb[i].length === 1 && nb[i][0][1] === 1 && !!nodes[nb[i][0][0]].hIso && nodes[nb[i][0][0]].z !== 1);
  const relabel = (keys: string[]) => { const u = [...new Set(keys)].sort(); const m = new Map(u.map((k, i) => [k, i])); return keys.map((k) => m.get(k)!); };
  // Tarjan's bridges and vertex-biconnected blocks. Two rings meeting only at a
  // spiro atom cannot supply each other's second cis/trans centre. The chirality
  // of a 3,9-disubstituted spiro[5.5]undecane is axial (IUPAC Gold Book,
  // "axial chirality" and "chirality axis").
  const order = new Array<number>(nb.length).fill(-1), low = new Array<number>(nb.length).fill(0);
  const bridge = new Set<string>();
  const blocks: number[][][] = nb.map(() => []);
  const path: number[] = [];
  let t = 0;
  for (let root = 0; root < nb.length; root++) {
    if (order[root] >= 0) continue;
    order[root] = low[root] = t++;
    const stack: { v: number; from: number; k: number }[] = [{ v: root, from: -1, k: 0 }];
    while (stack.length) {
      const top = stack[stack.length - 1];
      if (top.k < nb[top.v].length) {
        const w = nb[top.v][top.k++][0];
        if (w === top.from) continue;
        if (order[w] >= 0) { low[top.v] = Math.min(low[top.v], order[w]); continue; }
        order[w] = low[w] = t++;
        path.push(w);
        stack.push({ v: w, from: top.v, k: 0 });
        continue;
      }
      stack.pop();
      const up = stack[stack.length - 1];
      if (!up) continue;
      low[up.v] = Math.min(low[up.v], low[top.v]);
      if (low[top.v] > order[up.v]) { bridge.add(`${up.v},${top.v}`); bridge.add(`${top.v},${up.v}`); }
      if (low[top.v] >= order[up.v]) {
        const block = [up.v];
        while (path.length) {
          const k = path.pop()!;
          block.push(k);
          if (k === top.v) break;
        }
        if (block.length > 2) for (const k of block) blocks[k].push(block);
      }
    }
  }
  const inRing = (i: number, j: number) => !bridge.has(`${i},${j}`);
  // (a single, double or aromatic bond in a ring is one kind: it may be either in another Kekulé
  // form, so a phenyl drawn with aromatic bonds and one with alternating bonds, or a naphthyl in
  // any of its three Kekulé forms, are alike; the atoms' own hydrogens and bond counts still tell
  // a CH=CH arm from a CH2CH2 one, as groupForm in labels.ts does)
  const bondKey = (i: number, j: number, o: number) => ((o === 1 || o === 2 || o === 1.5) && inRing(i, j) ? 'r' : String(o));
  const heavy = nb.map((l) => l.filter(([j]) => !loneH[j]));
  let cls = relabel(nodes.map((n, i) => {
    const h = n.hIso && [...n.hIso, ...nb[i].flatMap(([j]) => (loneH[j] ? [nodes[j].iso] : []))].sort((p, q) => p - q);
    return `${n.z}|${n.label}|${n.charge}|${n.iso}|${n.rad}|${h?.join(',') ?? -1}|${heavy[i].length}`;
  }));
  // (told apart further by their neighbors' classes until nothing changes: only the neighbors of an atom whose class was split are looked
  // at again, as a chain of thousands of atoms is told apart from its ends, one more atom at a time)
  const size = new Map<number, number>();
  for (const c of cls) size.set(c, (size.get(c) ?? 0) + 1);
  let fresh = size.size;
  for (let look = nodes.map((_, i) => i); look.length;) {
    const split = new Map<number, Map<string, number[]>>();
    for (const i of look) {
      const kinds = split.get(cls[i]) ?? split.set(cls[i], new Map()).get(cls[i])!, kind = heavy[i].map(([j, o]) => `${bondKey(i, j, o)}:${cls[j]}`).sort().join(';');
      (kinds.get(kind) ?? kinds.set(kind, []).get(kind)!).push(i);
    }
    const next = new Set<number>();
    for (const [c, kinds] of split) {
      // (those not looked at are all alike still, and unlike these: they keep the class, or else the first kind does)
      let keep = [...kinds.values()].reduce((n, m) => n + m.length, 0) === size.get(c);
      for (const members of kinds.values()) {
        if (keep) { keep = false; continue; }
        size.set(c, size.get(c)! - members.length);
        size.set(fresh, members.length);
        // (a hydrogen drawn out is not among its atom's heavy neighbors, and tells it nothing new)
        for (const i of members) { cls[i] = fresh; if (!loneH[i]) for (const [j] of heavy[i]) next.add(j); }
        fresh++;
      }
    }
    look = [...next];
  }
  // A tetrahedral centre as the engine reads one: carbon (or silicon, germanium) with four single
  // bonds or three and a hydrogen; a quaternary N⁺; phosphorus or arsenic with three single bonds
  // (its lone pair the fourth group), four (P⁺), or four with one =O or =S; sulfur or selenium with
  // three, one of them =O or =N (a sulfoxide, a sulfilimine), or all single as S⁺ (a sulfonium), or with
  // four, two of them =O or =N (a sulfoximine; a sulfone's two =O are alike, so it is none).
  const tetrahedral = (i: number): boolean => {
    const a = read[i];
    const n = nb[i].length, ch = a.charge;
    const doubles = nb[i].filter(([, o]) => o !== 1);
    const doubleTo = (zs: number[]) => doubles.length === 1 && doubles[0][1] === 2 && zs.includes(nodes[doubles[0][0]].z);
    if (hs[i] < 0) return false;
    switch (a.z) {
      // (two hydrogens only when they differ: CHD)
      case 6: case 14: case 32: return ch === 0 && new Set(a.hIso!).size === hs[i] && n + hs[i] === 4 && !doubles.length;
      case 7: return ch === 1 && hs[i] === 0 && n === 4 && !doubles.length;
      case 15: case 33: return hs[i] === 0 && ((ch === 0 && n === 3 && !doubles.length) || (ch === 1 && n === 4 && !doubles.length) || (ch === 0 && n === 4 && doubleTo([8, 16, 34])));
      case 16: case 34: return hs[i] === 0 && ((n === 3 && ((ch === 0 && doubleTo([7, 8])) || (ch === 1 && !doubles.length)))
        || (n === 4 && ch === 0 && doubles.length === 2 && doubles.every(([j, o]) => o === 2 && (nodes[j].z === 7 || nodes[j].z === 8))));
      default: return false;
    }
  };
  const full = new Set<number>(), ring = new Set<number>();
  ids.forEach((_, i) => {
    if (!tetrahedral(i)) return;
    // (a drawn H, D or T on its own is the same group as one in the label: CH with a drawn D is CHD)
    const groupKey = (j: number) => read[j].z === 1 && nb[j].length === 1 && hs[j] === 0 && !read[j].charge ? `h${read[j].iso}` : `c${cls[j]}`;
    const byClass = new Map<string, number[]>();
    for (const [j] of nb[i]) byClass.set(groupKey(j), [...(byClass.get(groupKey(j)) ?? []), j]);
    const hKeys = (read[i].hIso ?? []).map((m) => `h${m}`);
    const groups = new Set([...byClass.keys(), ...hKeys]);
    if (groups.size === nb[i].length + hKeys.length) { full.add(i); return; }
    // (a spiro atom whose two rings each have the same two different groups on it, C5 of 1,6-dioxaspiro[4.4]nonane:
    // the rings can be exchanged by turning them, not by a mirror, so it is a center with no partner needed; the spiro
    // ketals of E. L. Eliel and S. H. Wilen, Stereochemistry of Organic Compounds, 1994, section 14-4)
    if (blocks[i].length === 2 && nb[i].length === 4 && groups.size === 2 && blocks[i].every((block) => { const l = nb[i].filter(([j]) => block.includes(j)); return l.length === 2 && cls[l[0][0]] !== cls[l[1][0]]; })) { full.add(i); return; }
    // one pair alike, both ring branches, and the rest different (a hydrogen or lone pair is one of the rest)
    const pairs = [...byClass.values()].filter((l) => l.length > 1);
    if (pairs.length === 1 && pairs[0].length === 2 && groups.size === nb[i].length + hKeys.length - 1 && pairs[0].every((j) => inRing(i, j))) ring.add(i);
  });
  const out = new Set<number>([...full].map((i) => ids[i]));
  // Another such atom in the same rings, or past spiro atoms with two like branches each way, each
  // of which turns the next ring a quarter round: past two (or any even number) the end rings lie in
  // one plane again and the ends are cis or trans; past one or three the chirality is axial. (The
  // same as for the end groups of a cumulene: an even number of double bonds, as in an allene, gives
  // axial chirality and an odd number cis and trans. IUPAC Gold Book, "axial chirality" and "cumulenes".)
  const likePair = (s: number, block: number[]): boolean => {
    const l = nb[s].map(([j]) => j).filter((j) => block.includes(j));
    return l.length === 2 && cls[l[0]] === cls[l[1]];
  };
  const partner = (i: number): boolean => {
    const other = (k: number) => k !== i && (full.has(k) || ring.has(k));
    // (a spiro atom: in the ring its two like branches are of, not its other one, whose center it is no partner of)
    const own = blocks[i].length > 1 ? blocks[i].filter((block) => likePair(i, block)) : blocks[i];
    if (own.some((block) => block.some(other))) return true;
    const seen = new Set(blocks[i]);
    const todo = own.map((block) => ({ block, turns: 0 }));
    for (const { block, turns } of todo) for (const s of block) {
      if (s === i || blocks[s].length !== 2 || !likePair(s, block)) continue;
      const next = blocks[s].find((b) => b !== block)!;
      if (seen.has(next) || !likePair(s, next)) continue;
      seen.add(next);
      if ((axial || turns % 2 === 1) && next.some((k) => k !== s && other(k))) return true;
      todo.push({ block: next, turns: turns + 1 });
    }
    return false;
  };
  for (const i of ring) {
    if (!partner(i)) continue;
    // A bridgehead of a bridged ring system (norbornane, 2-oxabicyclo[2.2.2]octane: three ring
    // bonds) is held one way round by its bridges, unless it is a ring fusion (decalin): its third
    // ring neighbour, beside the alike pair, another such atom bonded straight to it.
    const ringNbrs = nb[i].filter(([j]) => inRing(i, j)).map(([j]) => j);
    // (not a spiro atom, whose ring bonds are two in each of its ring systems: 8-methyl-1-oxaspiro[4.5]decane's C5)
    if (blocks[i].some((block) => ringNbrs.filter((j) => block.includes(j)).length >= 3) && !ringNbrs.some((j) => cls[j] !== undefined && (full.has(j) || ring.has(j)) && !nb[i].some(([k]) => k !== j && cls[k] === cls[j]))) continue;
    out.add(ids[i]);
  }
  return out;
}

/** The most atoms of an abbreviation labelReadAsGroup opens up: telling long chains apart takes a pass for each step along them. */
export const MOST_GROUP_ATOMS = 200;

/**
 * The atoms an abbreviation stands for, as possibleStereocentres reads it to tell it from other
 * groups: a label on one bond to the atoms `inside` (Et, Ph, OMe, CO2Me), joined at its first atom.
 * Null for a label it tells by its text: one with an R group in it (OR, CO2R), a coordination bond,
 * stereo marks of its own (@ or / in its SMILES: two that differ only in them are not alike), more
 * than MOST_GROUP_ATOMS atoms, a bond that meets a later atom of it, or more than one bond.
 */
export function labelReadAsGroup(doc: Doc, id: number, inside: (atom: number) => boolean): MiniGraph | null {
  const open = openedLabel(doc, id, inside);
  return open && !open.k ? open.g : null;
}

/** A label's atoms with atom `k`, the one its bond meets, as the first. */
function startingAt(g: MiniGraph, k: number): MiniGraph {
  const to = (x: number) => (x === 0 ? k : x === k ? 0 : x), atoms = g.atoms.slice();
  [atoms[0], atoms[k]] = [atoms[k], atoms[0]];
  return { atoms, bonds: g.bonds.map((b) => ({ ...b, a: to(b.a), b: to(b.b) })) };
}

/** labelReadAsGroup's atoms of a label, whichever of them (`k`) its one bond meets. */
function openedLabel(doc: Doc, id: number, inside: (atom: number) => boolean): { g: MiniGraph; k: number } | null {
  const a = doc.atoms.get(id);
  if (!a?.label) return null;
  // (a bond to an atom that isn't `inside` counts too: a label between two atoms is no group hanging off by one bond)
  const joins = (doc.adj.get(id) ?? []).filter((k) => !outsideValence(doc.bonds.get(k)!));
  const join = joins.length === 1 ? doc.bonds.get(joins[0])! : undefined;
  if (!join || !inside(join.a1 === id ? join.a2 : join.a1)) return null;
  // (the bond's order tells how some labels read: NC is an isocyanide on a single bond only)
  const ext = joinValence(join);
  const g = atomLabelGraph(a, ext);
  if (!g || g.atoms.length > MOST_GROUP_ATOMS || g.atoms.some((m) => m.dummy || m.chiral || m.dbl) || g.bonds.some((b) => b.order === 9)) return null;
  return { g, k: laterJoin(doc, a, join, g) };
}

/** Which later atom of its label a label's one bond joins (0: the first, or it has more bonds or none). */
function laterJoin(doc: Doc, a: Atom, join?: Bond, g?: MiniGraph | null): number {
  if (!join) {
    const joins = (doc.adj.get(a.id) ?? []).filter((k) => !outsideValence(doc.bonds.get(k)!));
    if (joins.length !== 1 || !a.label) return 0;
    join = doc.bonds.get(joins[0])!;
  }
  const ext = joinValence(join), at = join.a1 === a.id ? join.beginAttach : join.endAttach;
  // (a character of an abbreviation, or of a group kept from a file that isn't the label as written,
  // tells no atom: the bond joins the first, as the molfile writer joins it)
  const read = at && a.group ? g ?? atomLabelGraph(a, ext) : null;
  if (!at || (a.group && !(read && readAsWritten(labelGraph(a.label!, ext), read)))) return 0;
  return labelJoinAt(a.label!, ext, at, ext, otherIsMetal(doc, join, a.id), read).k ?? 0;
}

/**
 * The bonds of a drawing that are in a ring: all but its bridges (Tarjan's bridge finding). With `skip`, the bonds
 * it says are not walked (none of them closes a ring, and none is in the set).
 */
export function ringBondIds(doc: Doc, skip?: (b: Bond) => boolean): Set<number> {
  const order = new Map<number, number>(), low = new Map<number, number>();
  const bridges = new Set<number>();
  let t = 0;
  for (const root of doc.atoms.keys()) {
    if (order.has(root)) continue;
    order.set(root, t); low.set(root, t); t++;
    // (depth first, without recursion: each atom with the bond it came by and its bonds still to look at)
    const stack: { atom: number; via: number; bonds: number[]; k: number }[] = [{ atom: root, via: -1, bonds: [...(doc.adj.get(root) ?? [])], k: 0 }];
    while (stack.length) {
      const top = stack[stack.length - 1];
      if (top.k < top.bonds.length) {
        const bid = top.bonds[top.k++];
        if (bid === top.via) continue;
        const o = doc.bonds.get(bid);
        if (!o || skip?.(o)) continue;
        const w = o.a1 === top.atom ? o.a2 : o.a1;
        if (order.has(w)) { low.set(top.atom, Math.min(low.get(top.atom)!, order.get(w)!)); continue; }
        order.set(w, t); low.set(w, t); t++;
        stack.push({ atom: w, via: bid, bonds: [...(doc.adj.get(w) ?? [])], k: 0 });
        continue;
      }
      stack.pop();
      const up = stack[stack.length - 1];
      if (!up) continue;
      low.set(up.atom, Math.min(low.get(up.atom)!, low.get(top.atom)!));
      if (low.get(top.atom)! > order.get(up.atom)!) bridges.add(top.via);
    }
  }
  const out = new Set<number>();
  for (const [id, b] of doc.bonds) if (!bridges.has(id) && !skip?.(b)) out.add(id);
  return out;
}

/**
 * A hydrogen or ionic bond: a contact between atoms, not a bond of the molecule's skeleton, so a "ring" it
 * closes is no ring for a mirror image (mirrorRule). A partial bond is not one: a transition state's ring
 * closed by partial bonds (a Zimmerman-Traxler or Cope chair) is drawn as a ring, its bold front edge kept.
 */
export const contactBond = (b: Bond): boolean => b.display === 'hydrogen' || b.display === 'ionic';

/** Whether an atom has no bond but contacts (contactBond), or none at all: a label there is a molecule or an ion of its own, the SO4 2− beside an Fe2+. */
export const onContactsOnly = (doc: Doc, id: number): boolean => (doc.adj.get(id) ?? []).every((bid) => { const b = doc.bonds.get(bid); return !b || contactBond(b); });

/**
 * A bond the chemistry engine gets no bond for: a contact (contactBond) or a partial bond. None closes a
 * ring across a double bond or is one of its groups for E and Z (Clean Up's covalentIndexes).
 */
export const notCovalent = (b: Bond): boolean => contactBond(b) || b.order === PARTIAL;

/** A display turned over: a wedge becomes a hashed wedge and back, a plain bold bond a plain hashed one and back, and a dashed one (read as away from the viewer) bold. */
export function turnedDisplay(d: BondDisplay): BondDisplay {
  if (d === 'bold') return 'hash';
  if (d === 'hash' || d === 'dash') return 'bold';
  return turnedOverWedge(d);
}

/**
 * How a mirror image that means the same molecule draws each bond of a drawing (the rule made
 * once for it; the drawing's structure must not change while it is used). A wedge is turned over
 * (hashed and hollow too), and a plain bold, hashed or dashed single bond read for a stereocentre
 * (stereoAnchor) that is not a ring bond. A ring's plain bold or hashed edge is turned over when
 * the chemistry engine reads it as the wedge of a stereocentre (one it can read a configuration
 * for, possibleStereocentres, or one end of an axial spiro system), or as the one that shows a chiral axis (a biaryl's ring drawn with a
 * bold edge, axis-keep.ts): kept as it was, the mirror image would invert that centre or axis. On a
 * ring atom with no configuration to keep (the front edge of a ring in perspective, a
 * methylcyclohexane's C1) it stays as drawn. Any other bond stays as drawn.
 */
export function mirrorRule(doc: Doc): (b: Bond) => BondDisplay {
  let rings: Set<number> | null = null;
  // possibleStereocentres for each structure asked about
  const centres = new Map<number, Set<number>>();
  const isCentre = (id: number) => {
    let got = centres.get(id);
    if (!got) {
      const f = doc.fragmentOf(id);
      got = stereocentresWithLabels(doc, f, true);
      for (const x of f) centres.set(x, got);
    }
    return got.has(id);
  };
  // the bonds that show the chiral axes of each structure asked about
  const axes = new Map<number, Set<number>>();
  const showsAxis = (b: Bond) => {
    let got = axes.get(b.a1);
    if (!got) {
      const f = doc.fragmentOf(b.a1);
      got = new Set(drawnAxes(doc, f).flatMap((x) => x.shownBy));
      for (const x of f) axes.set(x, got);
    }
    return got.has(b.id);
  };
  // the heavy edge of each Haworth ring is turned over whole: in front of the page, it goes behind it
  let sugars: Set<number> | null = null;
  return (b) => {
    const at = stereoAnchor(doc, b);
    if (at === null) return b.display;
    if ((sugars ??= haworthEdges(doc, new Set(doc.atoms.keys()))).has(b.id)) return turnedDisplay(b.display);
    if (isWedge(b.display)) return turnedDisplay(b.display);
    // (a ring closed only by a hydrogen or ionic bond is no ring; one closed by a partial bond, as a
    // transition state's chair, is: see contactBond)
    rings ??= ringBondIds(doc, contactBond);
    if (!rings.has(b.id)) return turnedDisplay(b.display);
    return stereoSense(b) !== 'either' && ((isCentre(at) && meetsCentre(doc, b, at)) || showsAxis(b)) ? turnedDisplay(b.display) : b.display;
  };
}

/** A ring-fusion H drawn as a mark, in a mirror image that is the same molecule: toward you for away (H-Dot for H-Dash). */
export function turnedHDot(h: 'dot' | 'dash'): 'dot' | 'dash' {
  return h === 'dot' ? 'dash' : 'dot';
}

/**
 * True when a structure could have a stereo label: a stereo bond, a double bond with something on
 * both ends, or an H-Dot or H-Dash (a ring-fusion hydrogen toward or away from the reader, which
 * the molfile writer turns into a hashed or wedged bond).
 */
export function mayHaveStereo(doc: Doc, atoms: Iterable<number>): boolean {
  for (const id of atoms) {
    if (doc.atoms.get(id)?.hDot) return true;
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!;
      if (b.a1 !== id) continue;
      // (a wedge on a 1½ bond counts too, stereoSense)
      if (stereoSense(b)) return true;
      if (b.order === 2 && doc.degree(b.a1) >= 2 && doc.degree(b.a2) >= 2) return true;
    }
  }
  return false;
}

// ------------------------------------------------------------------ labels from the chemistry engine

/** Labels for one molfile, by molfile atom number (0-based). */
export interface StereoTags {
  /** False when the chemistry engine could not read the structure. */
  ok: boolean;
  /** The worker timed out for the first time on this structure and is restarting. */
  retryable?: boolean;
  /** R, S, r or s at an atom (Ra or Sa at the middle atom of an allene). */
  atoms: [number, string][];
  /** E or Z on the double bond between two atoms; Ra or Sa on a chiral axis. */
  bonds: [number, number, string][];
  /** Atoms (by index) whose label the rules can't decide, because an undefined group sets the order. */
  undecided?: number[];
  /** Double bonds (by their atoms' indexes) whose E/Z the rules can't decide. */
  undecidedBonds?: [number, number][];
}

/**
 * How undefined groups (R, Ar, labels that can't be read) rank. The CIP rules rank by atomic
 * number, so they can't place such a group: with 'undecided', a label that would change with what
 * the group is gets none; with 'highest', the group ranks above every real atom, as in ChemDraw.
 */
export type GenericRule = 'undecided' | 'highest';
export const GENERIC_RULE: GenericRule = 'undecided';

/**
 * R/S and E/Z from RDKit for a molfile, by the CIP rules of the 2013 IUPAC recommendations
 * (P-92; RDKit's CIP labeler follows J. Chem. Inf. Model. 2018, 58, 1755).
 * Atoms listed in `skip` (those inside abbreviation labels, whose positions the drawing doesn't
 * fix) get no label, nor do double bonds that end at one. Unassigned centres ("?") get no label
 * either. Undefined groups are written as the superheavy element Og (see toMolfile) and ranked by
 * `generic`. For 'undecided' the labels are worked out again with the undefined groups standing
 * for groups of every rank (lighter than carbon, and each element of the structure with only
 * hydrogens or with the heaviest possible neighbours, and elements between those), and a label
 * that changes is listed as undecided instead, as is every label at a centre carrying an undefined
 * group itself. Both V2000 and V3000 molfiles (more than 999 atoms) are probed.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function stereoTags(RDKit: any, molblock: string, skip: readonly number[] = [], generic: GenericRule = GENERIC_RULE, groups: readonly [number, string][] = [], /** Called between the readings of a structure with undefined groups, which can be many. */ beat: () => void = () => {}): StereoTags {
  const high = readTags(RDKit, molblock, skip);
  if (generic === 'highest' || !high.ok) return high;
  const table = readCtab(molblock);
  if (!table || !table.atoms.some((a) => a.sym === 'Og')) return high;
  // (one R at most, highest everywhere, and still no center: none for any other R)
  if (!high.atoms.length && !high.bonds.length && !high.undecided?.length && new Set(groups.map(([, name]) => name)).size < 2) return high;
  let blocks: { all: string[]; hydrogen: string | null };
  try {
    blocks = probeBlocks(table, groups, beat);
  } catch (e) {
    if (!(e instanceof V2000Overflow)) throw e;
    // (probes that can't be written can't show that a label holds whatever the group is: a label in a
    // structure (a connected part of the drawing) with an undefined group is undecided; one in a
    // structure without any keeps its label, which no group can change)
    const part = table.atoms.map((_, k) => k);
    const top = (k: number): number => { while (part[k] !== k) k = part[k] = part[part[k]]; return k; };
    for (const b of table.bonds) part[top(b.a)] = top(b.b);
    const withGroup = new Set(table.atoms.flatMap((a, k) => (a.sym === 'Og' ? [top(k)] : [])));
    const free = (i: number) => i >= 0 && i < part.length && !withGroup.has(top(i));
    return {
      ok: true,
      atoms: high.atoms.filter(([i]) => free(i)),
      bonds: high.bonds.filter(([i]) => free(i)),
      undecided: high.atoms.filter(([i]) => !free(i)).map(([i]) => i),
      undecidedBonds: high.bonds.filter(([i]) => !free(i)).map(([i, j]) => [i, j] as [number, number]),
    };
  }
  const runs = [high, ...blocks.all.map((b) => { beat(); return readTags(RDKit, b, skip); }).filter((r) => r.ok)];
  // (R as H: a center it leaves with two alike groups, CH3 and CH2R, is none then, and keeps its label for every other R)
  const bare = blocks.hydrogen === null ? null : readTags(RDKit, blocks.hydrogen, skip);
  const atomLabels = new Map<number, Set<string>>();
  const bondLabels = new Map<string, Set<string>>();
  const key = (i: number, j: number) => (i < j ? `${i},${j}` : `${j},${i}`);
  [...runs, ...(bare?.ok ? [bare] : [])].forEach((r) => {
    for (const [i, l] of r.atoms) (atomLabels.get(i) ?? atomLabels.set(i, new Set()).get(i)!).add(l);
    for (const [i, j, l] of r.bonds) (bondLabels.get(key(i, j)) ?? bondLabels.set(key(i, j), new Set()).get(key(i, j))!).add(l);
  });
  // An undefined group on the stereocentre itself (or beside another group on one end of a double
  // bond) can rank anywhere among its neighbours, between any two of them too, and swapping it
  // with the one next to it in rank swaps the descriptor: such a label is always undecided, however
  // the probes came out (they can't stand for every group in between).
  const near = new Map<number, number[]>();
  for (const b of table.bonds) {
    (near.get(b.a) ?? near.set(b.a, []).get(b.a)!).push(b.b);
    (near.get(b.b) ?? near.set(b.b, []).get(b.b)!).push(b.a);
  }
  const heavy = (i: number) => (near.get(i) ?? []).filter((j) => table.atoms[j]?.sym !== 'H');
  const besideGeneric = (i: number) => heavy(i).some((j) => table.atoms[j]?.sym === 'Og');
  const endUndecided = (i: number, other: number) => {
    const subs = heavy(i).filter((j) => j !== other);
    return subs.length >= 2 && subs.some((j) => table.atoms[j]?.sym === 'Og');
  };
  const sameIn = (n: number, labels: Set<string>) => labels.size === 1 && n === runs.length;
  const atoms: [number, string][] = [], undecided: number[] = [];
  for (const [i, ls] of atomLabels) {
    const n = runs.filter((r) => r.atoms.some(([j]) => j === i)).length;
    if (sameIn(n, ls) && !besideGeneric(i)) atoms.push([i, [...ls][0]]); else undecided.push(i);
  }
  const bonds: [number, number, string][] = [], undecidedBonds: [number, number][] = [];
  for (const [k, ls] of bondLabels) {
    const [i, j] = k.split(',').map(Number);
    const n = runs.filter((r) => r.bonds.some(([p, q]) => key(p, q) === k)).length;
    if (sameIn(n, ls) && !endUndecided(i, j) && !endUndecided(j, i)) bonds.push([i, j, [...ls][0]]); else undecidedBonds.push([i, j]);
  }
  return { ok: true, atoms, bonds, undecided, undecidedBonds };
}

/** Bonds an element makes, for the stand-ins below. */
const PROBE_VALENCE: Record<string, number> = { B: 3, C: 4, N: 3, O: 2, Si: 4, P: 3, S: 2, Ge: 4, As: 3, Se: 2, Sn: 4, Sb: 3, Te: 2, Pb: 4, F: 1, Cl: 1, Br: 1, I: 1 };
/** The stand-in elements in the CIP order (by atomic number), for the in-between probes. */
const PROBE_ORDER = ['B', 'C', 'N', 'O', 'F', 'Si', 'P', 'S', 'Cl', 'Ge', 'As', 'Se', 'Br', 'Sn', 'Sb', 'Te', 'I', 'Pb']; // duplicate-ok: must be in the CIP order; the NMR list is the order of a model's features
/** Those of them few structures have. */
const RARE_PROBES: ReadonlySet<string> = new Set(['Ge', 'As', 'Sn', 'Sb', 'Te', 'Pb']);

/** A molfile's connection table, V2000 or V3000, and a way to write it again with atoms changed and added. */
export interface Ctab {
  atoms: { sym: string; x: number; y: number }[];
  bonds: { a: number; b: number; order: number }[];
  /** The molfile with these atoms' elements changed, and these atoms (each on a single bond to atom `to`) added. */
  write(sym: Map<number, string>, added: { x: number; y: number; sym: string; to: number }[]): string;
}

/** A bond type's order for counting valence (BIOVIA CTfile Formats: 4 aromatic; 5 to 8 queries, 9 coordination and 10 hydrogen take none). */
const ctabOrder = (t: number) => (t >= 1 && t <= 3 ? t : t === 4 ? 1.5 : 0);

/** Most atoms or bonds a V2000 molfile's three-column counts can hold (BIOVIA CTfile Formats). */
const V2000_MAX = 999;

/** Thrown by `Ctab.write` when the molfile it was asked for would be a V2000 one with a count past 999 and no way to write it as V3000 was given. */
export class V2000Overflow extends Error {}

/**
 * Read a molfile's connection table, V2000 or V3000 (BIOVIA CTfile Formats); null when it can't be
 * read. A V2000 table with atoms or bonds added past 999 can't keep its three-column counts: it is
 * written as V3000 then, by `toV3000` (default: v2000AsV3000, which keeps every wedge and hash),
 * and `write` throws V2000Overflow when that can't be done.
 */
export function readCtab(molblock: string, toV3000: (v2000: string) => string | null = v2000AsV3000): Ctab | null {
  const lines = molblock.split(/\r?\n/);
  if (lines[3]?.includes('V3000')) return readV3000(lines);
  // (the atom and bond lines the file has; one that has fewer than its counts line says is unreadable)
  // (a damaged bond count reads the bond lines there are, as the file readers do: v2000Counts)
  const table = v2000Lines(lines), c = v2000Counts(lines[3] ?? '');
  const na = table?.atoms.length ?? 0, nb = table?.bonds.length ?? 0;
  if (!table || !c || !(na > 0) || na !== c.atoms || (c.bonds !== null ? nb !== c.bonds : table.skipped > 0)) return null;
  const atoms = lines.slice(4, 4 + na).map((l) => ({ sym: l.slice(31, 34).trim(), x: parseFloat(l.slice(0, 10)), y: parseFloat(l.slice(10, 20)) }));
  const bonds = lines.slice(4 + na, 4 + na + nb).map((l) => ({ a: parseInt(l.slice(0, 3), 10) - 1, b: parseInt(l.slice(3, 6), 10) - 1, order: ctabOrder(parseInt(l.slice(6, 9), 10)) }));
  if (bonds.some((b) => !(b.a >= 0 && b.a < na) || !(b.b >= 0 && b.b < na))) return null;
  // (the same table as V3000, made when first needed)
  let widened: Ctab | null | undefined;
  return {
    atoms, bonds,
    write(sym, added) {
      const atomLines = lines.slice(4, 4 + na), bondLines = lines.slice(4 + na, 4 + na + nb);
      for (const [k, e] of sym) atomLines[k] = atomLines[k].slice(0, 31) + e.padEnd(3) + atomLines[k].slice(34);
      for (const p of added) {
        atomLines.push(`${molCoord(p.x).padStart(10)}${molCoord(p.y).padStart(10)}${'0.0000'.padStart(10)} ${p.sym.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`);
        bondLines.push(`${String(p.to + 1).padStart(3)}${String(atomLines.length).padStart(3)}  1  0`);
      }
      // (the counts would run into each other, or a hydrogen's coordinates its ten columns (fitsV2000): written as V3000)
      if (atomLines.length > V2000_MAX || bondLines.length > V2000_MAX || added.some((p) => !fitsV2000(p.x) || !fitsV2000(p.y))) {
        if (widened === undefined) {
          const wide = toV3000(molblock);
          const table = wide ? readCtab(wide) : null;
          widened = table && table.atoms.length === na && table.bonds.length === nb ? table : null;
        }
        if (!widened) throw new V2000Overflow('too many atoms or bonds for a V2000 molfile');
        return widened.write(sym, added);
      }
      const counts = String(atomLines.length).padStart(3) + String(bondLines.length).padStart(3) + lines[3].slice(6);
      return [...lines.slice(0, 3), counts, ...atomLines, ...bondLines, ...lines.slice(4 + na + nb)].join('\n');
    },
  };
}

/** A V3000 connection table ("M  V30" lines, a line ending in "-" going on to the next). */
function readV3000(lines: string[]): Ctab | null {
  const head = lines.slice(0, 4);
  const body: string[] = [];
  const tail: string[] = [];
  let pending = '';
  // (a writer may put more spaces after "M  V30" on every line: taken off, as the other readers do)
  const indent = v30Indent(lines.slice(4));
  for (const l of lines.slice(4)) {
    if (!l.startsWith('M  V30 ')) { if (pending) return null; tail.push(l); continue; }
    if (tail.length) return null;
    const t = pending ? pending + v30Continued(l, indent) : l.slice(7).trimStart();
    // (spaces after the "-" don't stop it going on, as the molfile reader has it)
    if (t.trimEnd().endsWith('-')) { pending = t.trimEnd().slice(0, -1); continue; }
    pending = '';
    body.push(t);
  }
  const at = (tag: string) => body.indexOf(tag);
  const a0 = at('BEGIN ATOM'), a1 = at('END ATOM'), b0 = at('BEGIN BOND'), b1 = at('END BOND');
  const ci = body.findIndex((t) => t.startsWith('COUNTS '));
  if (a0 < 0 || a1 < a0 || ci < 0 || ci > a0 || (b0 >= 0) !== (b1 > b0) || (b0 >= 0 && b0 < a1)) return null;
  const words = (t: string) => t.trim().split(/\s+/);
  // bonds name their atoms by the atoms' own IDs, which needn't run 1, 2, 3… without gaps (BIOVIA
  // CTfile Formats, V3000 atom block); a repeated ID or a bond to an ID the block hasn't got is unreadable
  const ids = new Map<number, number>();
  const atoms = body.slice(a0 + 1, a1).map((t, k) => {
    const w = words(t);
    const id = /^\d+$/.test(w[0]) ? Number(w[0]) : NaN;
    if (Number.isFinite(id) && !ids.has(id)) ids.set(id, k);
    return { sym: w[1], x: parseFloat(w[2]), y: parseFloat(w[3]) };
  });
  const bondRows = b0 >= 0 ? body.slice(b0 + 1, b1) : [];
  const atomOf = (w: string | undefined) => (w !== undefined && /^\d+$/.test(w) ? ids.get(Number(w)) ?? -1 : -1);
  const bonds = bondRows.map((t) => { const w = words(t); return { a: atomOf(w[2]), b: atomOf(w[3]), order: ctabOrder(parseInt(w[1], 10)) }; });
  if (ids.size !== atoms.length || atoms.some((a) => !a.sym || !Number.isFinite(a.x)) || bonds.some((b) => b.a < 0 || b.b < 0)) return null;
  // IDs for added atoms and bonds: after the largest the file uses, so none is used twice
  const idOf = [...ids].sort((p, q) => p[1] - q[1]).map(([id]) => id);
  const lastAtomId = idOf.reduce((m, id) => Math.max(m, id), 0);
  const lastBondId = bondRows.reduce((m, t) => Math.max(m, parseInt(words(t)[0], 10) || 0), 0);
  return {
    atoms, bonds,
    write(sym, added) {
      const atomRows = body.slice(a0 + 1, a1).map((t, k) => {
        const e = sym.get(k);
        if (!e) return t;
        const w = words(t);
        w[1] = e;
        return w.join(' ');
      });
      const bondOut = [...bondRows];
      added.forEach((p, k) => {
        const id = lastAtomId + k + 1;
        atomRows.push(`${id} ${p.sym} ${molCoord(p.x)} ${molCoord(p.y)} 0 0`);
        // (p.to is one of the file's own atoms, by position)
        bondOut.push(`${lastBondId + k + 1} 1 ${idOf[p.to]} ${id}`);
      });
      const cw = words(body[ci]);
      cw[1] = String(atomRows.length); cw[2] = String(bondOut.length);
      const out = body.slice(0, a0 + 1).map((t, k) => (k === ci ? cw.join(' ') : t));
      out.push(...atomRows, 'END ATOM');
      if (b0 >= 0) out.push(...body.slice(a1 + 1, b0));
      if (bondOut.length) out.push('BEGIN BOND', ...bondOut, 'END BOND');
      out.push(...body.slice(b0 >= 0 ? b1 + 1 : a1 + 1));
      const wrapped = out.flatMap(v30Lines);
      return [...head, ...wrapped, ...tail].join('\n');
    },
  };
}

/**
 * Copies of a molfile with its undefined-group stand-ins (Og) replaced by other groups: boron
 * (lighter than every common atom but H), each element of the structure carrying hydrogens (the
 * lowest such group) or Og atoms (the highest), and an element between each two of those, so a
 * group ranking between two of the structure's elements is tried too. Stand-ins with the same
 * label in `groups` (molfile index, label) are the same group; different groups (R1, R2) also get
 * copies where each is the highest while the others are the lowest, and the other way round.
 * A stand-in's free places are counted from its bond orders, not its number of bonds. So that a group can come between
 * two chains that differ further out (CH2CH2OH and CH2CH2CH3), each element is tried with each element bonded to it in the structure on it
 * too, and a carbon with one. `hydrogen`: the copy with every R that can be H made one, or null.
 */
function probeBlocks(table: Ctab, groups: readonly [number, string][], beat: () => void): { all: string[]; hydrogen: string | null } {
  const generic: number[] = [], elements = new Set<string>();
  const used = new Array<number>(table.atoms.length).fill(0);
  table.atoms.forEach((a, k) => {
    if (a.sym === 'Og') generic.push(k);
    else if (PROBE_VALENCE[a.sym]) elements.add(a.sym);
  });
  if (!generic.length) return { all: [], hydrogen: null };
  for (const b of table.bonds) { used[b.a] += b.order; used[b.b] += b.order; }
  // (an element between each two in the CIP order that the structure has, B counted as one)
  const present = PROBE_ORDER.map((e, i) => (e === 'B' || elements.has(e) ? i : -1)).filter((i) => i >= 0);
  // (each of those between, where the structure has one with no stand-in there too, gallium or iron: the middle one may be on one side of it only)
  const others = [...new Set(table.atoms.map((a) => a.sym))].filter((s) => s !== 'Og' && !PROBE_VALENCE[s]).map((s) => elementNumber(s) ?? 0);
  for (let k = 1; k < present.length; k++) {
    if (present[k] - present[k - 1] < 2) continue;
    const between = PROBE_ORDER.slice(present[k - 1] + 1, present[k]), [lo, hi] = [present[k - 1], present[k]].map((i) => elementNumber(PROBE_ORDER[i])!);
    if (others.some((z) => z > lo && z < hi)) for (const e of between) elements.add(e);
    else {
      // (the middle one of the common elements too, where another of those between is the middle one of all)
      const common = between.filter((e) => !RARE_PROBES.has(e));
      elements.add(PROBE_ORDER[(present[k] + present[k - 1]) >> 1]);
      if (common.length) elements.add(common[((common.length + 1) >> 1) - 1]);
    }
  }
  /** The molfile with each generic atom k made `pick(k)`: an element, and the atoms (Og by default) that fill its free places, all or one of them. */
  const build = (pick: (k: number) => { e: string; heavy: boolean; with?: string; one?: boolean }): string => {
    beat();
    const sym = new Map<number, string>();
    const added: { x: number; y: number; sym: string; to: number }[] = [];
    for (const k of generic) {
      const { e, heavy, with: on = 'Og', one } = pick(k);
      const taken = Math.ceil(used[k] - 1e-6), room = e === 'H' ? 1 - taken : (PROBE_VALENCE[e] ?? 0) - taken;
      // (a metal M with five bonds or more: a light one with as many, sulfur to six, in place of the elements that can't have them)
      if (e !== 'Og' && taken > 4 && !heavy) sym.set(k, taken > 6 ? 'Ti' : 'S');
      if (e === 'Og' || room < 0) continue;
      sym.set(k, e);
      if (!heavy) continue;
      const { x, y } = table.atoms[k];
      for (let m = 0; m < (one ? Math.min(1, room) : room); m++) {
        const ang = (2 * Math.PI * m) / room + 0.3;
        added.push({ x: x + 0.4 * Math.cos(ang), y: y + 0.4 * Math.sin(ang), sym: on, to: k });
      }
    }
    return table.write(sym, added);
  };
  const same = build(() => ({ e: 'Og', heavy: false }));
  const out = [build(() => ({ e: 'B', heavy: false }))];
  for (const e of elements) {
    out.push(build(() => ({ e, heavy: false })));
    out.push(build(() => ({ e, heavy: true })));
  }
  // (two chains that differ further out do so by an atom one of them has on another: the pairs bonded in the structure, few in a large one too;
  // a halogen has no place for another atom)
  const pairs = new Map<string, [string, string]>();
  for (const b of table.bonds) for (const [e, f] of [[b.a, b.b], [b.b, b.a]].map(([x, y]) => [table.atoms[x].sym, table.atoms[y].sym])) {
    if ((PROBE_VALENCE[e] ?? 0) > 1 && PROBE_VALENCE[f]) pairs.set(`${e} ${f}`, [e, f]);
  }
  for (const [e, f] of pairs.values()) {
    out.push(build(() => ({ e, heavy: true, with: f })));
    if (e === 'C') out.push(build(() => ({ e, heavy: true, with: f, one: true })));
  }
  const groupOf = new Map(groups);
  const names = [...new Set(generic.map((k) => groupOf.get(k) ?? `#${k}`))];
  if (names.length > 1 && names.length <= 12) {
    for (const name of names) {
      const mine = (k: number) => (groupOf.get(k) ?? `#${k}`) === name;
      out.push(build((k) => (mine(k) ? { e: 'Og', heavy: false } : { e: 'B', heavy: false })));
      out.push(build((k) => (mine(k) ? { e: 'B', heavy: false } : { e: 'Og', heavy: false })));
    }
  }
  // (R, R1 and R′ can be H; Ar, X and M can't)
  const bare = generic.filter((k) => used[k] <= 1 && /^R(?![a-z])/.test(groupOf.get(k) ?? ''));
  const hydrogen = bare.length ? build((k) => (bare.includes(k) ? { e: 'H', heavy: false } : { e: 'Og', heavy: false })) : null;
  return { all: [...new Set(out)].filter((b) => b !== same), hydrogen };
}

/** Properties block lines of a V2000 molfile that say nothing about the stereo labels: superatom (abbreviation) S-groups. */
const SGROUP_LINE = /^M {2}(SAL|SBL|SAP|SMT|SDS|SPA|SNC|SCN|SDI)\b/;

/**
 * A V2000 molfile written as V3000 (BIOVIA CTfile Formats, both sections) with its atoms and bonds in
 * the same order: elements, places, charges, isotopes, radicals, valences, R-group numbers, map
 * numbers and every bond's wedge, hash or wavy stereo (CFG=), whether or not a stereocenter needs
 * it (an allene's or a biaryl's wedge, which the chemistry engine's own V3000 writer leaves out).
 * Superatom S-groups are left out (an abbreviation's name doesn't change a label). Null for any
 * other atom field, bond field or property the stereo labels might depend on and this doesn't write.
 */
export function v2000AsV3000(molblock: string): string | null {
  const lines = molblock.split(/\r?\n/);
  const table = v2000Lines(lines);
  if (!table || table.skipped || table.short) return null;
  const num = (t: string) => (/^ *-?\d* *$/.test(t) ? parseInt(t, 10) || 0 : NaN);
  const atoms: { sym: string; x: string; y: string; z: string; map: number; val: number; chg: number; iso: number; rad: number; rg: number }[] = [];
  for (const l of table.atoms) {
    const xyz = [l.slice(0, 10), l.slice(10, 20), l.slice(20, 30)].map((t) => parseFloat(t));
    const sym = l.slice(31, 34).trim();
    // dd (mass difference), ccc (charge), sss, hhh, bbb, vvv, HHH, then mmm (map number) at 60 to 63
    const f = [34, 36, 39, 42, 45, 48, 51, 54, 57, 60, 63, 66].map((c, k, all) => num(l.slice(c, k + 1 < all.length ? all[k + 1] : c + 3)));
    if (!sym || xyz.some((v) => !Number.isFinite(v)) || f.some((v) => Number.isNaN(v))) return null;
    const [dd, ccc, , hhh, , vvv, , , , mmm] = f;
    if (dd || hhh) return null;
    // ccc: 1, 2, 3 are +3, +2, +1; 4 a doublet radical; 5, 6, 7 are −1, −2, −3 (until an M  CHG or M  RAD line replaces them)
    const chg = ccc >= 1 && ccc <= 3 ? 4 - ccc : ccc >= 5 && ccc <= 7 ? 4 - ccc : 0;
    atoms.push({ sym, x: xyz[0].toFixed(4), y: xyz[1].toFixed(4), z: xyz[2].toFixed(4), map: mmm, val: vvv, chg, iso: 0, rad: ccc === 4 ? 2 : 0, rg: 0 });
  }
  const bonds: string[] = [];
  for (const [k, l] of table.bonds.entries()) {
    const [a, b, order, stereo, ...rest] = [0, 3, 6, 9, 12, 15, 18].map((c) => num(l.slice(c, c + 3)));
    if ([a, b, order, stereo].some((v) => Number.isNaN(v)) || rest.some((v) => v)) return null;
    // V2000 stereo 1 up, 6 down, 4 either (single) and 3 cis or trans either (double): V3000 CFG 1, 3, 2
    const cfg = stereo === 1 ? 1 : stereo === 6 ? 3 : stereo === 4 || stereo === 3 ? 2 : 0;
    if (stereo && !cfg) return null;
    bonds.push(`${k + 1} ${order} ${a} ${b}${cfg ? ` CFG=${cfg}` : ''}`);
  }
  let chargeLines = false;
  for (let i = 4 + table.atoms.length + table.bonds.length; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith('M  END')) break;
    if (l.startsWith('A  ')) { i++; continue; }
    if (!l.trim() || l.startsWith('V  ') || SGROUP_LINE.test(l) || (l.startsWith('M  STY') && /^(?: +\d+ +SUP)+ *$/.test(l.slice(9)))) continue;
    const m = /^M {2}(CHG|ISO|RAD|RGP)/.exec(l);
    if (!m) return null;
    const n = num(l.slice(6, 9));
    if (!(n > 0)) return null;
    if ((m[1] === 'CHG' || m[1] === 'RAD') && !chargeLines) { chargeLines = true; for (const at of atoms) { at.chg = 0; at.rad = 0; } }
    for (let k = 0; k < n; k++) {
      const at = atoms[num(l.slice(9 + 8 * k, 13 + 8 * k)) - 1], v = num(l.slice(13 + 8 * k, 17 + 8 * k));
      if (!at || Number.isNaN(v)) return null;
      if (m[1] === 'CHG') at.chg = v; else if (m[1] === 'ISO') at.iso = v; else if (m[1] === 'RAD') at.rad = v; else at.rg = v;
    }
  }
  const chiral = num(lines[3].slice(12, 15)) === 1 ? 1 : 0;
  const body = ['BEGIN CTAB', `COUNTS ${atoms.length} ${bonds.length} 0 0 ${chiral}`, 'BEGIN ATOM',
    ...atoms.map((a, k) => [k + 1, a.sym, a.x, a.y, a.z, a.map, ...(a.chg ? [`CHG=${a.chg}`] : []), ...(a.rad ? [`RAD=${a.rad}`] : []),
      ...(a.val ? [`VAL=${a.val === 15 ? -1 : a.val}`] : []), ...(a.iso ? [`MASS=${a.iso}`] : []), ...(a.rg ? [`RGROUPS=(1 ${a.rg})`] : [])].join(' ')),
    'END ATOM', ...(bonds.length ? ['BEGIN BOND', ...bonds, 'END BOND'] : []), 'END CTAB'];
  return [...lines.slice(0, 3), '  0  0  0     0  0            999 V3000', ...body.map((t) => `M  V30 ${t}`), 'M  END', ''].join('\n');
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function readTags(RDKit: any, molblock: string, skip: readonly number[]): StereoTags {
  const mol = RDKit.get_mol(molblock);
  if (!mol || !mol.is_valid()) {
    mol?.delete?.();
    return { ok: false, atoms: [], bonds: [] };
  }
  try {
    const tags = JSON.parse(mol.get_stereo_tags());
    const skipped = new Set(skip);
    const clean = (l: unknown) => String(l).replace(/[()]/g, '');
    const atoms: [number, string][] = [];
    for (const [i, l] of tags.CIP_atoms ?? []) {
      const t = clean(l);
      if (/^[RSrs]$/.test(t) && !skipped.has(i)) atoms.push([i, t]);
    }
    const bonds: [number, number, string][] = [];
    for (const [i, j, l] of tags.CIP_bonds ?? []) {
      const t = clean(l);
      if (/^[EZ]$/.test(t) && !skipped.has(i) && !skipped.has(j)) bonds.push([i, j, t]);
    }
    // axial chirality, which the engine doesn't label (biaryls, N-aryl lactams and indoles, allenes, alkylidenecycloalkanes)
    const axial = axialTags(molblock, skip, 'rings');
    for (const [i, l] of axial.atoms) {
      const k = atoms.findIndex(([j]) => j === i);
      if (k >= 0) atoms.splice(k, 1);
      atoms.push([i, l]);
    }
    for (const b of axial.bonds) bonds.push(b);
    return { ok: true, atoms, bonds };
  } finally {
    mol.delete();
  }
}

// ------------------------------------------------------------------ what a label says

/** R and S at a phosphorus, sulfur or the like that gives its lone pair to a metal or boron: with that atom as its fourth group, or `free`, as the ligand's on its own (Edit ▸ Settings). */
export const donorStereo = { free: false };

/** How axial chirality is written: Ra/Sa, or as helicity P/M (Edit ▸ Settings). */
export const axialStyle = { helicity: false };

/** A worked-out descriptor as shown: Ra and Sa become M and P when helicity is chosen (Ra = M, Sa = P). */
export function shownDescriptor(d: string): string {
  return axialStyle.helicity ? asHelicity(d) : d;
}

/** A worked-out descriptor as its label says it: (R), or R with the parentheses off. */
export function stereoText(d: string): string {
  const t = shownDescriptor(d);
  return stereoLook.parens ? `(${t})` : t;
}

/** The size a stereo label with none of its own is drawn at, for an atom label of `labelSize`. */
export const stereoSize = (labelSize: number): number => (stereoLook.size / 100) * labelSize;

/** An atom's or bond's label that has a place and size of its own: one Chemweave placed (`auto`) has them only while Settings gives the size it was saved at (to 1%, or half the 1/20 pt a .cdx file has sizes in: a file has it, and older ones a scaled bond's line width too, to the hundredth). A typed one stays as it is. */
export function ownStereoLabel(x: Pick<Atom | Bond, 'stereoLabel' | 's'>, labelSize: number): StereoLabel | undefined {
  const l = x.stereoLabel;
  return l?.auto && !l.manual && Math.abs(l.size - stereoSize(labelSize) * (x.s ?? 1)) > Math.max(0.0251, l.size * 0.01) ? undefined : l;
}

/** The descriptor a label's text gives and nothing more, (R) or R; null for a text that says more, (R*) or rel-(S). */
const plainDescriptor = (t: string): string | null => /^(?:[RSrsEZMP]|[RS]a)$/.exec(inParens(t) ? t.trim().slice(1, -1) : t.trim())?.[0] ?? null;

const inParens = (t: string): boolean => /^\(.*\)$/.test(t.trim());

/** A label's text without parentheses round a plain descriptor: (R) and R are one label. */
export const bareLabel = (t: string): string => plainDescriptor(t) ?? t;

/** A label's text the same however Settings shows it: without parentheses, and helicity as Ra or Sa. */
export const stereoKey = (t: string): string => { const d = bareLabel(t); return d === 'M' ? 'Ra' : d === 'P' ? 'Sa' : d; };

/** The text a label came with from its file, as drawn: a plain descriptor with or without parentheses, as Settings says. */
export function fileStereoText(l: StereoLabel): string {
  const d = plainDescriptor(l.text);
  return d === null || inParens(l.text) === stereoLook.parens ? l.text : stereoLook.parens ? `(${d})` : d;
}

/** How far right a label with a place of its own starts for `text`: one drawn with parentheses it was placed without, or the other way round, keeps its middle. A label with no text of its own has the place of its descriptor in parentheses. */
function placedShift(l: StereoLabel, text: string, measure: Measure): number {
  const d = plainDescriptor(text), placed = placedStereoText(l, text);
  if (l.manual || d === null || plainDescriptor(placed) === null || inParens(placed) === inParens(text)) return 0;
  return (measure(placed, l.size) - measure(text, l.size)) / 2;
}

/** The text that a stereo label's place is the start of, where `text` is shown: its own, or the worked-out descriptor in parentheses. */
export const placedStereoText = (l: StereoLabel, text: string | null): string => l.text || (plainDescriptor(text ?? '') === null ? text ?? '' : `(${plainDescriptor(text ?? '')})`);

/** Ra and Sa as helicity, M and P; any other descriptor as it is. */
const asHelicity = (d: string): string => (d === 'Ra' ? 'M' : d === 'Sa' ? 'P' : d);

/**
 * Text of an atom's stereo label as drawn, or null for none. A label typed by hand stays as typed;
 * otherwise it shows the worked-out descriptor, falling back to the text saved in the file while
 * the chemistry engine hasn't looked at the structure, can't read it, or the rules can't decide it.
 */
/**
 * Where a label from ChemDraw's file disagrees with what the rules work out, and the file's label
 * still stands: the two, for a warning. (ChemDraw may be reading a group label differently.)
 */
export function stereoDisagrees(kind: 'a' | 'b', x: Atom | Bond, info: StereoInfo | null | undefined): { file: string; rules: string } | null {
  const l = x.stereoLabel;
  if (!l?.fromFile || l.manual || !info?.asFirst?.(kind, x.id)) return null;
  const d = kind === 'a' ? info.atom(x.id) : info.bond(x.id);
  if (!d) return null;
  // (either way of writing a chiral axis agrees, whichever Settings shows: (Ra) and (M) are one)
  const file = l.text.trim(), bare = bareLabel(file);
  return bare === d || bare === asHelicity(d) ? null : { file, rules: stereoText(d) };
}

export function atomStereoText(a: Atom, info: StereoInfo | null): string | null {
  const l = a.stereoLabel;
  if (l?.manual) return l.text || null;
  if (l?.fromFile && info?.asFirst?.('a', a.id)) return fileStereoText(l) || null;
  if (!a.showStereo && !l) return null;
  const d = info?.atom(a.id);
  if (d === undefined) return l ? fileStereoText(l) || null : null;
  return d ? stereoText(d) : null;
}

export function bondStereoText(b: Bond, info: StereoInfo | null): string | null {
  const l = b.stereoLabel;
  if (l?.manual) return l.text || null;
  if (l?.fromFile && info?.asFirst?.('b', b.id)) return fileStereoText(l) || null;
  if (!b.showStereo && !l) return null;
  const d = info?.bond(b.id);
  if (d === undefined) return l ? fileStereoText(l) || null : null;
  return d ? stereoText(d) : null;
}

/** Each descriptor that a mirror image turns into another one (IUPAC 2013 recommendations, chapter P-9; r, s, m, p, E and Z stay). */
const MIRRORED: Readonly<Record<string, string>> = { R: 'S', S: 'R', Ra: 'Sa', Sa: 'Ra', Rp: 'Sp', Sp: 'Rp', M: 'P', P: 'M' };

/**
 * The labels a file came with, on the structures (`whole`) mirrored entirely (`ids`), turned into the mirror image's: (Sa)
 * is then (Ra). Only of a structure that `shows` a configuration, as a wedge does. One the rules give no descriptor of their own keeps showing its text, which would say the wrong hand.
 * Not one typed by hand. Call inside the flip's edit.
 */
export function mirrorFileLabels(doc: Doc, ids: ReadonlySet<number>, whole: Iterable<number>, shows: (structure: ReadonlySet<number>) => boolean): void {
  const seen = new Set<number>();
  for (const start of whole) {
    if (seen.has(start)) continue;
    const structure = doc.fragmentOf(start);
    for (const id of structure) seen.add(id);
    if (![...structure].every((id) => ids.has(id)) || !shows(structure)) continue;
    const turned = (l: Atom['stereoLabel']) => {
      if (!l?.fromFile || l.manual) return null;
      // (each of a list, (2R,3S), with the parentheses it came with; r, s, m, p, E and Z among them stay: (2R,3s,4E))
      const [, open, list, close] = /^(\(?)([^()]*)(\)?)$/.exec(l.text.trim()) ?? [];
      const parts = list?.split(',').map((x) => /^(\s*(?:\d+[a-z]?['′″]*)?)(R|S|Ra|Sa|Rp|Sp|M|P|r|s|m|p|E|Z)(\s*)$/.exec(x));
      return parts?.length && parts.every((x) => x) && parts.some((x) => x![2] in MIRRORED) ? { ...l, text: `${open}${parts.map((x) => `${x![1]}${MIRRORED[x![2]] ?? x![2]}${x![3]}`).join()}${close ?? ''}` } : null;
    };
    for (const id of structure) {
      const label = turned(doc.atoms.get(id)!.stereoLabel);
      if (label) { mirrorFirst(doc, 'a', id, label); doc.updateAtom(id, { stereoLabel: label }); }
      for (const bid of doc.adj.get(id) ?? []) {
        const b = doc.bonds.get(bid)!, on = b.a1 === id ? turned(b.stereoLabel) : null;
        if (on) { mirrorFirst(doc, 'b', bid, on); doc.updateBond(bid, { stereoLabel: on }); }
      }
    }
  }
}

/**
 * What the rules first said of a label that is about to be mirrored, kept for the mirrored one as its mirror image: a
 * label that an edit had already made void stays void. (Kept by the label's text, so Undo finds the old record.)
 */
function mirrorFirst(doc: Doc, kind: 'a' | 'b', id: number, turned: NonNullable<Atom['stereoLabel']>): void {
  const was = firstKey(kind, id, kind === 'a' ? doc.atoms.get(id) : doc.bonds.get(id));
  const first = doc.firstRead()?.get(was);
  if (first === undefined) return;
  const now = firstKey(kind, id, { stereoLabel: turned });
  doc.firstLabels = new Map(doc.firstLabels ?? []).set(now, first === null ? null : MIRRORED[first] ?? first);
}

// ------------------------------------------------------------------ where a label goes

/** Where a stereo label's text starts (its baseline), its size and style. */
export interface PlacedLabel { x: number; y: number; size: number; italic: boolean }

export type Measure = (text: string, size: number) => number;

/** How far out a label sits: its centre is half a bond length from the atom or bond (as ChemDraw). */
const OUT = 0.5;
/** If a label can't be fitted that close without touching something, it moves further out. */
const RINGS = [OUT, 0.65, 0.8, 1.0, 1.25];
const STEP = 5 * Math.PI / 180;
/** How many labels deep the placer looks back (see StereoPlacer.depth). */
const MAX_DEPTH = 100;

/** Ink box of a stereo label from where its text starts (parentheses reach above the capitals and below the baseline). */
function labelBox(p: PlacedLabel, w: number): Rect {
  return { x1: p.x, y1: p.y - 0.73 * p.size, x2: p.x + w, y2: p.y + 0.12 * p.size };
}

/** A label placed with its capitals centred on `c`. */
function centred(c: Vec, w: number, size: number): PlacedLabel {
  return { x: c.x - w / 2, y: c.y + 0.358 * size, size, italic: true };
}

/** Signed distance from a box to a bond drawn `r` thick on each side (negative = overlapping). */
function boxToSegment(b: Rect, p: Vec, q: Vec, r: number): number {
  const c = { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 };
  if (segmentHitsRect(p, q, b)) return distToSegment(c, p, q) - Math.hypot(b.x2 - c.x, b.y2 - c.y) - r;
  const toBox = (v: Vec) => Math.hypot(Math.max(b.x1 - v.x, 0, v.x - b.x2), Math.max(b.y1 - v.y, 0, v.y - b.y2));
  const corners = [{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y1 }, { x: b.x1, y: b.y2 }, { x: b.x2, y: b.y2 }];
  return Math.min(toBox(p), toBox(q), ...corners.map((v) => distToSegment(v, p, q))) - r;
}

function segmentHitsRect(p: Vec, q: Vec, b: Rect): boolean {
  // clip the segment against the box (Liang-Barsky)
  let t0 = 0, t1 = 1;
  const dx = q.x - p.x, dy = q.y - p.y;
  for (const [den, num] of [[-dx, p.x - b.x1], [dx, b.x2 - p.x], [-dy, p.y - b.y1], [dy, b.y2 - p.y]]) {
    if (den === 0) { if (num < 0) return false; continue; }
    const t = num / den;
    if (den < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
}

/** Distance between two boxes (negative = overlapping, by how far they reach into each other). */
function boxDistance(a: Rect, b: Rect): number {
  const dx = Math.max(b.x1 - a.x2, a.x1 - b.x2), dy = Math.max(b.y1 - a.y2, a.y1 - b.y2);
  return dx < 0 && dy < 0 ? Math.max(dx, dy) : Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
}

/** Boxes of an atom's label text, as the drawing lays it out. */
function labelBoxesOf(doc: Doc, measure: Measure): (a: Atom) => Rect[] {
  return (a) => {
    if (a.attach || a.multi) return [];
    const spec = labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(a.id), doc.degree(a.id), !a.hideCharge, !!a.showCarbon);
    if (!spec) return [];
    Object.assign(spec, labelLook(a));
    const k = a.s ?? 1;
    const m = doc.style.marginWidth * k;
    return layoutLabel(spec, labelBonds(doc, a), doc.style.labelSize * k, measure, a.just).boxes
      .map((b) => ({ x1: a.x + b.x1 - m, y1: a.y + b.y1 - m, x2: a.x + b.x2 + m, y2: a.y + b.y2 + m }));
  };
}

interface Obstacles { segs: { p: Vec; q: Vec; r: number }[]; boxes: Rect[] }

/**
 * Finds a spot for each stereo label that has no saved spot of its own: about half a bond length
 * out, where it is furthest from bonds, atom labels and the other stereo labels near it, moving
 * further out only when there is no room close in. It also places atom numbers (the ' key). As in
 * ChemDraw, labels are placed in a fixed order (E/Z first, then atom by atom: the number, then the
 * R/S label), each keeping clear of the ones placed before it, so the same drawing always gives
 * the same spots on screen and in the saved file.
 */
export class StereoPlacer {
  private labelBoxes: (a: Atom) => Rect[];
  private boxCache = new Map<number, Rect[]>();
  private preview: boolean;
  private firstAtom = new Map<number, Rect | null>();
  private firstBond = new Map<number, Rect | null>();
  private firstNumber = new Map<number, Rect | null>();
  private done = new Map<string, PlacedLabel>();
  private doneNumber = new Map<string, NumberPlace>();

  /**
   * `measure` gives text widths (of stereo labels and atom labels); with `preview`, the labels
   * drawn only on screen count as well. Make a new one after the drawing changes.
   */
  constructor(private doc: Doc, private measure: Measure, opts: { preview?: boolean } = {}) {
    this.labelBoxes = labelBoxesOf(doc, measure);
    this.preview = !!opts.preview;
  }

  private grid: Map<string, number[]> | null = null;

  /** Atoms within `r` of a point (found through a grid of the drawing, made once). */
  private atomsNear(p: Vec, r: number): number[] {
    const cell = this.doc.style.bondLength;
    const n = Math.ceil(r / cell);
    const cx = Math.floor(p.x / cell), cy = Math.floor(p.y / cell);
    // (a damaged file's bond length of next to nothing has more cells than there are atoms, or so many that i + 1 is i
    // again and the walk never ends: the atoms are gone through instead)
    if (!(n <= 20) || !Number.isSafeInteger(Math.abs(cx) + n) || !Number.isSafeInteger(Math.abs(cy) + n)) {
      return [...this.doc.atoms.values()].filter((a) => Math.hypot(a.x - p.x, a.y - p.y) <= r).map((a) => a.id);
    }
    if (!this.grid) {
      this.grid = new Map();
      for (const a of this.doc.atoms.values()) {
        const k = `${Math.floor(a.x / cell)},${Math.floor(a.y / cell)}`;
        (this.grid.get(k) ?? this.grid.set(k, []).get(k)!).push(a.id);
      }
    }
    const out: number[] = [];
    for (let i = cx - n; i <= cx + n; i++) for (let j = cy - n; j <= cy + n; j++) {
      for (const id of this.grid.get(`${i},${j}`) ?? []) {
        const a = this.doc.atoms.get(id)!;
        if (Math.hypot(a.x - p.x, a.y - p.y) <= r) out.push(id);
      }
    }
    return out;
  }

  private boxesOf(a: Atom): Rect[] {
    let b = this.boxCache.get(a.id);
    if (!b) this.boxCache.set(a.id, b = this.labelBoxes(a));
    return b;
  }

  /** Where an atom's R/S label goes: its saved spot, or one worked out. */
  atom(a: Atom, text: string): PlacedLabel {
    const l = ownStereoLabel(a, this.doc.style.labelSize);
    if (l) return { x: a.x + l.dx + placedShift(l, text, this.measure), y: a.y + l.dy, size: l.size, italic: !!l.italic };
    const key = `a${a.id}|${text}`;
    let p = this.done.get(key);
    if (!p) this.done.set(key, p = this.spotAtom(a, text, true));
    return p;
  }

  /**
   * Where an atom's enhanced stereo label (abs, &1, or1) goes: under its R/S label when that is
   * shown, or else where an R/S label would go.
   */
  enhanced(a: Atom, text: string): PlacedLabel {
    const rs = atomStereoText(a, this.doc.stereo);
    if (rs) {
      const p = this.atom(a, rs);
      return { x: p.x, y: p.y + p.size * 1.05, size: p.size, italic: false };
    }
    const key = `e${a.id}|${text}`;
    let p = this.done.get(key);
    if (!p) this.done.set(key, p = { ...this.spotAtom(a, text, true), italic: false });
    return p;
  }

  /** Where a double bond's E/Z label goes: its saved spot, or one worked out. */
  bond(b: Bond, text: string): PlacedLabel {
    const p = this.doc.atoms.get(b.a1)!, q = this.doc.atoms.get(b.a2)!;
    const l = ownStereoLabel(b, this.doc.style.labelSize);
    if (l) return { x: (p.x + q.x) / 2 + l.dx + placedShift(l, text, this.measure), y: (p.y + q.y) / 2 + l.dy, size: l.size, italic: !!l.italic };
    const key = `b${b.id}|${text}`;
    let pl = this.done.get(key);
    if (!pl) this.done.set(key, pl = this.spotBond(b, text, true));
    return pl;
  }

  /** Where an atom's number (the ' key) goes: its saved spot, or one worked out. */
  number(a: Atom): NumberPlace {
    const l = a.numberLabel;
    if (l) return { x: a.x + l.dx, y: a.y + l.dy, size: l.size };
    const key = `${a.id}|${a.atomNumber}`;
    let p = this.doneNumber.get(key);
    if (!p) this.doneNumber.set(key, p = this.spotNumber(a, true));
    return p;
  }

  /**
   * ChemDraw's choice of the six places round an atom (numberSlots): the one furthest, in angle,
   * from the atom's bonds, outside its rings, leaning to above and then to the left of the atom,
   * that touches no bond, label or stereo label placed before it.
   */
  private spotNumber(a: Atom, others: boolean): NumberPlace {
    const doc = this.doc;
    const k = a.s ?? 1;
    const L = doc.style.labelSize * k;
    const text = a.atomNumber ?? '';
    const w = this.measure(text, numberSize(L));
    // the atom's own label, without the clearance kept round it for bonds
    const m = doc.style.marginWidth * k;
    let own: Rect | null = null;
    for (const b of this.boxesOf(a)) {
      const r = { x1: b.x1 + m, y1: b.y1 + m, x2: b.x2 - m, y2: b.y2 - m };
      own = own ? { x1: Math.min(own.x1, r.x1), y1: Math.min(own.y1, r.y1), x2: Math.max(own.x2, r.x2), y2: Math.max(own.y2, r.y2) } : r;
    }
    const dirs = doc.neighbors(a.id).map((n) => (Math.atan2(a.y - n.y, n.x - a.x) * 180) / Math.PI);
    const apart = (x: number, y: number) => { const d = Math.abs(((x - y) % 360) + 360) % 360; return Math.min(d, 360 - d); };
    const obs = this.obstacles([a.id], { kind: 2, id: a.id, preview: false }, others, true);
    const rings = this.ringsAt(a);
    let best: { p: NumberPlace; score: number } | null = null, fallback: { p: NumberPlace; room: number } | null = null;
    // a map number's box: the slots are worked out for the box, moved out by its padding
    const boxed = isMapNumber(a), pad = boxed ? mapPad(numberSize(L)) : 0;
    const slots = numberSlots(a, L, w + 2 * pad, own).map((s) => boxed
      ? { dir: s.dir, p: { ...s.p, x: s.p.x + pad + 0.5 * pad * Math.cos((s.dir * Math.PI) / 180), y: s.p.y - 0.5 * pad * Math.sin((s.dir * Math.PI) / 180) } }
      : s);
    for (const slot of slots) {
      const box = boxed ? mapBox(slot.p, w) : numberBox(slot.p, w);
      const room = this.room(box, obs);
      if (!fallback || room > fallback.room + 1e-9) fallback = { p: slot.p, room };
      if (room < -1e-6) continue;
      const open = dirs.length ? Math.min(...dirs.map((d) => apart(d, slot.dir))) : 180;
      const c = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
      const inRing = rings.some((r) => inPolygon(c, r.pts));
      const score = open - (inRing ? 20 : 0) - 0.01 * apart(slot.dir, 120);
      if (!best || score > best.score) best = { p: slot.p, score };
    }
    return (best ?? fallback)!.p;
  }

  private spotAtom(a: Atom, text: string, others: boolean): PlacedLabel {
    const doc = this.doc;
    const k = a.s ?? 1;
    const size = stereoSize(doc.style.labelSize) * k;
    const L = doc.style.bondLength * k;
    const w = this.measure(text, size);
    const obs = this.obstacles([a.id], { kind: 1, id: a.id, preview: !atomStereoText(a, doc.stereo) }, others);
    // As ChemDraw does, a label goes inside a ring of single bonds when there is room, stays out
    // of rings with double bonds (their inner lines crowd it), and otherwise leans to above the
    // atom, then to the left.
    const rings = this.ringsAt(a);
    const pick = (ring: number, ang: number) => {
      const c = { x: a.x + ring * L * Math.cos(ang), y: a.y + ring * L * Math.sin(ang) };
      const p = centred(c, w, size);
      const room = this.room(labelBox(p, w), obs, 0.2 * size);
      const inRing = rings.find((r) => inPolygon(c, r.pts));
      const bonus = inRing ? (inRing.saturated ? 0.06 : -0.06) * L : 0;
      return { p, room, score: room + bonus - 0.03 * L * Math.sin(ang) - 1e-3 * L * Math.cos(ang) };
    };
    return this.best(RINGS, (ring) => {
      const cands = [];
      for (let ang = -Math.PI; ang < Math.PI - 1e-9; ang += STEP) cands.push(pick(ring, ang));
      // refine around the best direction
      const top = cands.reduce((x, y) => (y.score > x.score ? y : x));
      const ang0 = Math.atan2(top.p.y - 0.358 * size - a.y, top.p.x + w / 2 - a.x);
      for (let d = -STEP; d <= STEP + 1e-9; d += STEP / 10) cands.push(pick(ring, ang0 + d));
      return cands;
    });
  }

  private spotBond(b: Bond, text: string, others: boolean): PlacedLabel {
    const doc = this.doc;
    const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
    const k = b.s ?? 1;
    const size = stereoSize(doc.style.labelSize) * k;
    const L = len(sub(q, p)) || doc.style.bondLength * k;
    const w = this.measure(text, size);
    const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    const d = norm(sub(q, p));
    const up = d.x >= 0 ? { x: d.y, y: -d.x } : { x: -d.y, y: d.x }; // the side above the bond
    // only its own bond's neighbours count: it is already set off the bond itself
    const obs = this.obstacles([b.a1, b.a2], { kind: 0, id: b.id, preview: !bondStereoText(b, doc.stereo) }, others);
    // as ChemDraw does, the label goes on the side with fewer substituents (below a cis pair)
    let lean = 0;
    for (const end of [p, q]) for (const n of doc.neighbors(end.id)) {
      if (n.id === p.id || n.id === q.id) continue;
      lean += Math.sign((n.x - mid.x) * up.x + (n.y - mid.y) * up.y);
    }
    return this.best(RINGS, (ring) => {
      const cands = [];
      for (const side of [1, -1]) for (const s of [0, 0.1, -0.1, 0.2, -0.2, 0.3, -0.3]) {
        const c = { x: mid.x + s * L * d.x + side * ring * L * up.x, y: mid.y + s * L * d.y + side * ring * L * up.y };
        const pl = centred(c, w, size);
        const room = this.room(labelBox(pl, w), obs, 0.2 * size);
        // with room enough, the middle of the bond and then above it win
        cands.push({ p: pl, room, score: Math.min(room, 0.15 * L) - 0.1 * L * Math.abs(s) - 0.02 * L * side * Math.sign(lean) + (side > 0 ? 1e-3 * L : 0) });
      }
      return cands;
    });
  }

  /** The smallest rings through an atom, and whether each is all single bonds. */
  private ringsAt(a: Atom): { pts: Vec[]; saturated: boolean }[] {
    const doc = this.doc;
    const out: { pts: Vec[]; saturated: boolean }[] = [];
    const seen = new Set<string>();
    for (const bid of doc.adj.get(a.id) ?? []) {
      const ids = doc.ringThroughBond(bid);
      if (!ids) continue;
      const key = [...ids].sort((x, y) => x - y).join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      let saturated = true;
      for (let i = 0; i < ids.length; i++) {
        const rb = doc.bondBetween(ids[i], ids[(i + 1) % ids.length]);
        if (rb && rb.order !== 1) saturated = false;
      }
      out.push({ pts: ids.map((id) => doc.atoms.get(id)!), saturated });
    }
    return out;
  }

  /** The best-scoring candidate that touches nothing, trying the closest ring first. */
  private best(rings: number[], at: (ring: number) => { p: PlacedLabel; room: number; score: number }[]): PlacedLabel {
    let fallback: { p: PlacedLabel; room: number } | null = null;
    for (const ring of rings) {
      let top: { p: PlacedLabel; room: number; score: number } | null = null;
      for (const c of at(ring)) {
        if (!fallback || c.room > fallback.room + 1e-9) fallback = c;
        if (c.room >= 0 && (!top || c.score > top.score)) top = c;
      }
      if (top) return top.p;
    }
    return fallback!.p;
  }

  /**
   * How far a label's box is from the nearest obstacle (negative when it overlaps one). The box's
   * corners are rounded off by `round`: letters such as parentheses leave them empty.
   */
  private room(box: Rect, obs: Obstacles, round = 0): number {
    const inner = { x1: box.x1 + round, y1: box.y1 + round, x2: box.x2 - round, y2: box.y2 - round };
    let m = Infinity;
    for (const s of obs.segs) m = Math.min(m, boxToSegment(inner, s.p, s.q, s.r));
    for (const b of obs.boxes) m = Math.min(m, boxDistance(inner, b));
    return Math.min(m - round, 4 * this.doc.style.bondLength);
  }

  /**
   * Bonds, atom labels and stereo labels within two bonds of `from`. `self` is the label being
   * placed: saved labels always count, and labels without a saved spot count when they come
   * before it (E/Z labels, then R/S labels, each in order of id). Labels shown only on screen
   * count only for each other, so the drawing's own labels sit the same with or without them.
   * Without `others`, stereo labels are left out.
   */
  private obstacles(from: number[], self: { kind: 0 | 1 | 2; id: number; preview: boolean }, others: boolean, skipOwnLabel = false): Obstacles {
    const doc = this.doc;
    const near = new Set<number>(from);
    let ring = from;
    for (let depth = 0; depth < 2; depth++) {
      const next: number[] = [];
      for (const id of ring) for (const n of doc.neighbors(id)) if (!near.has(n.id)) { near.add(n.id); next.push(n.id); }
      ring = next;
    }
    // and whatever else is drawn close by (across a ring, or another structure)
    for (const id of from) for (const n of this.atomsNear(doc.atoms.get(id)!, 2 * doc.style.bondLength)) near.add(n);
    const segs: Obstacles['segs'] = [], boxes: Rect[] = [];
    const bonds = new Set<number>();
    for (const id of near) for (const bid of doc.adj.get(id) ?? []) bonds.add(bid);
    const st = doc.style, L = st.bondLength;
    for (const bid of bonds) {
      const b = doc.bonds.get(bid)!;
      if (self.kind === 0 && bid === self.id) continue; // an E/Z label is set off its own bond by its spot
      // half the drawn width, plus a little room: a double bond's second line, a bold bond, and a
      // wedge, which widens from its narrow end (a1) to its wide end in steps
      const m = 0.02 * L, p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
      if (b.order === 1 && isWedge(b.display)) {
        const r0 = st.lineWidth / 2, r1 = wedgeWidth(st) / 2;
        for (let k = 0; k < 4; k++) segs.push({ p: lerp(p, q, k / 4), q: lerp(p, q, (k + 1) / 4), r: r0 + ((r1 - r0) * (k + 1)) / 4 + m });
        continue;
      }
      const half = b.order >= 2 || b.order === 1.5 ? doubleBondGap(st) : b.display === 'bold' || b.display === 'hash' ? st.boldWidth / 2 : st.lineWidth / 2;
      segs.push({ p, q, r: half + m });
    }
    for (const id of near) if (!(skipOwnLabel && id === self.id)) boxes.push(...this.boxesOf(doc.atoms.get(id)!));
    if (others) {
      // E/Z labels first, then atom by atom: its number, then its R/S label
      const order = (kind: 0 | 1 | 2, id: number) => (kind === 0 ? [0, id, 0] : [1, id, kind === 2 ? 0 : 1]);
      const before = (kind: 0 | 1 | 2, id: number) => {
        const x = order(kind, id), y = order(self.kind, self.id);
        return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
      };
      for (const id of near) {
        const a = doc.atoms.get(id)!;
        if (!(self.kind === 1 && id === self.id)) {
          const box = this.labelOf(1, a, before(1, id) < 0, self.preview);
          if (box) boxes.push(box);
        }
        if (!(self.kind === 2 && id === self.id)) {
          const box = this.numberOf(a, before(2, id) < 0);
          if (box) boxes.push(box);
        }
      }
      for (const bid of bonds) {
        if (self.kind === 0 && bid === self.id) continue;
        const b = doc.bonds.get(bid)!;
        const box = this.labelOf(0, b, before(0, bid) < 0, self.preview);
        if (box) boxes.push(box);
      }
    }
    return { segs, boxes };
  }

  /**
   * How deep the placing of labels before labels has gone. Each label waits for the ones before
   * it near by, which wait for theirs; past this depth a label counts where it would go alone.
   */
  private depth = 0;

  private nested<T>(run: () => T): T {
    this.depth++;
    try { return run(); } finally { this.depth--; }
  }

  /** The box of an atom's number: its saved spot, or (when `auto`) where it was put. */
  private numberOf(a: Atom, auto: boolean): Rect | null {
    if (!a.showNumber || !a.atomNumber || a.attach) return null;
    if (!a.numberLabel && !auto) return null;
    if (!a.numberLabel && this.firstNumber.has(a.id)) return this.firstNumber.get(a.id)!;
    const p = a.numberLabel || this.depth < MAX_DEPTH ? this.nested(() => this.number(a)) : this.spotNumber(a, false);
    const box = (isMapNumber(a) ? mapBox : numberBox)(p, this.measure(a.atomNumber, p.size));
    if (!a.numberLabel) this.firstNumber.set(a.id, box);
    return box;
  }

  /** The box of another stereo label: its saved spot, or (when `auto`) where it was put. */
  private labelOf(kind: 0 | 1, x: Atom | Bond, auto: boolean, preview: boolean): Rect | null {
    const info = this.doc.stereo;
    let text = kind === 1 ? atomStereoText(x as Atom, info) : bondStereoText(x as Bond, info);
    if (!text && preview && this.preview && !x.showStereo && !x.stereoLabel) {
      const d = kind === 1 ? info?.atom(x.id) : info?.bond(x.id);
      // (as the renderer draws the preview: (M) for (Ra) when Settings writes axes as helicity)
      if (d) text = stereoText(d);
    }
    if (!text) return null;
    const saved = ownStereoLabel(x, this.doc.style.labelSize);
    if (!saved && !auto) return null;
    const cache = kind === 1 ? this.firstAtom : this.firstBond;
    if (!saved && cache.has(x.id)) return cache.get(x.id)!;
    const size = saved?.size ?? stereoSize(this.doc.style.labelSize) * (x.s ?? 1);
    const p = saved || this.depth < MAX_DEPTH
      ? this.nested(() => (kind === 1 ? this.atom(x as Atom, text) : this.bond(x as Bond, text)))
      : (kind === 1 ? this.spotAtom(x as Atom, text, false) : this.spotBond(x as Bond, text, false));
    const box = labelBox(p, this.measure(text, size));
    if (!saved) cache.set(x.id, box);
    return box;
  }
}

/** Where an atom's R/S label goes (see StereoPlacer). */
export function atomStereoPlace(doc: Doc, a: Atom, text: string, measure: Measure): PlacedLabel {
  return new StereoPlacer(doc, measure).atom(a, text);
}

/** Where a double bond's E/Z label goes (see StereoPlacer). */
export function bondStereoPlace(doc: Doc, b: Bond, text: string, measure: Measure): PlacedLabel {
  return new StereoPlacer(doc, measure).bond(b, text);
}

// ------------------------------------------------------------------ editing labels

/**
 * Show or hide stereo labels (call inside an edit). Showing marks every given atom and bond, as
 * ChemDraw's Show Stereochemistry does, so a stereocentre made later shows its label too.
 * Hiding also drops labels placed or typed by hand.
 */
export function setStereoShown(doc: Doc, atoms: Iterable<number>, bonds: Iterable<number>, show: boolean): void {
  for (const id of atoms) {
    const a = doc.atoms.get(id);
    if (!a || a.attach || a.multi) continue;
    if (show && !a.showStereo) doc.updateAtom(id, { showStereo: true });
    if (!show && (a.showStereo || a.stereoLabel)) doc.updateAtom(id, { showStereo: undefined, stereoLabel: undefined });
  }
  for (const id of bonds) {
    const b = doc.bonds.get(id);
    if (!b) continue;
    if (show && !b.showStereo) doc.updateBond(id, { showStereo: true });
    if (!show && (b.showStereo || b.stereoLabel)) doc.updateBond(id, { showStereo: undefined, stereoLabel: undefined });
  }
}

/**
 * Type an atom's or bond's stereo label by hand (call inside an edit); empty text goes back to
 * the worked-out label. The label stays where it was shown.
 */
export function setStereoText(doc: Doc, kind: 'a' | 'b', id: number, text: string, measure: Measure): void {
  const t = text.trim();
  if (kind === 'a') {
    const a = doc.atoms.get(id);
    if (!a) return;
    if (!t) {
      // the typed text goes too, so it isn't shown where the rules can't decide (or haven't yet);
      // the text it was typed over (a file's) comes back
      if (a.stereoLabel?.manual) doc.updateAtom(id, { stereoLabel: untyped(a.stereoLabel, measure) });
      return;
    }
    const p = atomStereoPlace(doc, a.stereoLabel?.manual ? { ...a, stereoLabel: untyped(a.stereoLabel, measure) } : a, t, measure);
    doc.updateAtom(id, { showStereo: true, stereoLabel: { text: t, dx: p.x - a.x, dy: p.y - a.y, size: p.size, italic: p.italic || undefined, manual: true, ...typedOverOf(a.stereoLabel), ...placedFor(a.stereoLabel) } });
  } else {
    const b = doc.bonds.get(id);
    if (!b) return;
    if (!t) {
      // the typed text goes too, so it isn't shown where the rules can't decide (or haven't yet);
      // the text it was typed over (a file's) comes back
      if (b.stereoLabel?.manual) doc.updateBond(id, { stereoLabel: untyped(b.stereoLabel, measure) });
      return;
    }
    const p = bondStereoPlace(doc, b.stereoLabel?.manual ? { ...b, stereoLabel: untyped(b.stereoLabel, measure) } : b, t, measure);
    const m = doc.atoms.get(b.a1)!, n = doc.atoms.get(b.a2)!;
    doc.updateBond(id, { showStereo: true, stereoLabel: { text: t, dx: p.x - (m.x + n.x) / 2, dy: p.y - (m.y + n.y) / 2, size: p.size, italic: p.italic || undefined, manual: true, ...typedOverOf(b.stereoLabel), ...placedFor(b.stereoLabel) } });
  }
}

/**
 * Give stereo labels shown on the drawing a size of their own, in points (call inside an edit): each grows or shrinks about
 * its middle and stays there from then on. A worked-out label is still worked out: the text drawn now is not kept as its
 * own, or it would stand when an edit leaves the rules undecided. Ones with nothing to show are left.
 */
export function setStereoSize(doc: Doc, atoms: Iterable<number>, bonds: Iterable<number>, size: number, measure: Measure): void {
  const placer = new StereoPlacer(doc, measure);
  const sized = (l: StereoLabel | undefined, text: string, p: PlacedLabel, at: Vec): StereoLabel => {
    const c = { x: p.x + measure(text, p.size) / 2, y: p.y - 0.358 * p.size };
    const q = centred(c, measure(text, size), size);
    const { auto: _a, ...kept } = l ?? {};
    void _a;
    const next: StereoLabel = { ...kept, text: l?.text ?? '', dx: q.x - at.x, dy: q.y - at.y, size, italic: p.italic || undefined };
    // (its place is that of the text it keeps)
    next.dx -= placedShift(next, text, measure);
    return next;
  };
  // (every label's place is worked out before any is changed: they make room for each other)
  const next: (() => void)[] = [];
  for (const id of atoms) {
    const a = doc.atoms.get(id), text = a && atomStereoText(a, doc.stereo);
    if (!a || !text) continue;
    const stereoLabel = sized(a.stereoLabel, text, placer.atom(a, text), a);
    next.push(() => doc.updateAtom(id, { stereoLabel }));
  }
  for (const id of bonds) {
    const b = doc.bonds.get(id), text = b && bondStereoText(b, doc.stereo);
    if (!b || !text) continue;
    const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
    const stereoLabel = sized(b.stereoLabel, text, placer.bond(b, text), { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
    next.push(() => doc.updateBond(id, { stereoLabel }));
  }
  for (const run of next) run();
}

/** What a label typed over this one keeps of it: its text (and whether that came from a file), once. */
function typedOverOf(l: StereoLabel | undefined): Pick<StereoLabel, 'typedOver'> {
  if (l?.manual) return l.typedOver ? { typedOver: l.typedOver } : {};
  return l?.text ? { typedOver: { text: l.text, ...(l.fromFile ? { fromFile: true } : {}) } } : {};
}

/** Whether a label typed over this one has a place and size Chemweave gave it (`auto`): when the typing is taken away it follows Settings again. */
const placedFor = (l: StereoLabel | undefined): Pick<StereoLabel, 'auto'> => (!l || l.auto ? { auto: true } : {});

/**
 * A typed label with its typing taken away: the text it was typed over, or none (review F057). It goes back to where it was
 * before the typing, which moved it by placedShift (a label dragged since keeps what it was dragged by).
 */
function untyped(l: StereoLabel, measure: Measure): StereoLabel {
  const { typedOver, manual: _m, fromFile: _f, ...rest } = l;
  void _m; void _f;
  const was: StereoLabel = { ...rest, text: typedOver?.text ?? '', ...(typedOver?.fromFile ? { fromFile: true } : {}) };
  return { ...was, dx: l.dx - placedShift(was, l.text, measure) };
}
