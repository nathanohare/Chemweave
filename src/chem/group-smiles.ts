// A drawn group written as SMILES, starting at the atom where it joins the rest of the
// structure, for nicknames of the person's own and contracted labels.

import { isMetalAtom, isOxideBond, joinValence, labelChargeOnRing, otherIsMetal, outsideValence, ringCarbonCharge, type Atom, type Bond, type Doc } from '../model';
import { GROUP_13, SYMBOLS, implicitHydrogens, lowestValence, maxValence, valenceOfBonds, hasImplicitH } from './elements';
import { labelIsotopeAtom, labelMarksGoTo, placeLabelCharge } from './label-own-marks';
import { atomLabelGraph, chargedDiatomic, freshSids, kekulize, labelDonates, labelAtomAt, labelGraph, labelJoinAt, MAX_LABEL_ATOMS, parseSmiles, readAsWritten, sidOf, type MiniAtom, type MiniBond, type MiniGraph } from './labels';
import { labelBridge } from './diatomic-bridge';
import { arrowStart } from './label-sides';
import { chargedMetal, joinsLater, laterJoinValence } from './later-joins';
import { shownValence } from './molfile';
import { labelHydrogens, labelWithoutCharge } from './hydrogen-count';
import { inCisRing } from './stereo-ring';
import { possibleStereocentres, stereoAnchor, stereoSense } from './stereo';
import { haworthFaces } from './haworth';
import { aromaticBondInRing } from './aromatic';
import { givenPairs, headDonations, ionOnMetal, labelBondsAt, labelOnMetal, metalZ } from './given-pairs';
import { groupFormula } from './group-formula';
import { chiralMark, doubleBondMarks } from './smiles-stereo';

/** Atoms written without brackets when they have no charge, isotope or fixed hydrogens. */
const PLAIN = new Set(['B', 'C', 'N', 'O', 'P', 'S', 'F', 'Cl', 'Br', 'I']);

/**
 * The group as a small graph, first atom `start`; labels on its end atoms (OMe, Ph) are opened up,
 * with a label's lone pair given to a metal as a coordination bond (order 9); `plain`: every line an
 * ordinary bond, as a label's text reads with it.
 */
export function groupGraph(doc: Doc, ids: Set<number>, start: number, why?: { join?: 'later' | 'gives' | 'radical' }, plain = false): MiniGraph | null {
  const g: MiniGraph = { atoms: [], bonds: [] };
  const index = new Map<number, number>();
  const donors = new Map<number, number>();
  const orderOf = (b: Bond) => b.order === 4 || (b.order === 1.5 && !aromaticBondInRing(doc, b.id)) ? 1 : b.order;
  const order = [start, ...[...ids].filter((id) => id !== start)];
  // (where each label's atoms are, for the bond its own stereo marks name)
  const labelHeads = new Map<number, { base: number; n: number }>();
  // Labels inside the group read from their text: a bond that meets another of a label's
  // characters (ChemDraw's BeginAttach and EndAttach) joins that atom, as the molfile writer joins
  // it (F–CH2CH2–Cl has F and Cl on different carbons); otherwise the label's first atom.
  const labelAt = new Map<number, { base: number; label: string; ext: number; n: number; kept?: MiniGraph }>();
  // (an N2, O2 or CH2CH2 label between two atoms: the bond that meets a later atom of it, and which; labelBridge)
  const bridgeEnd = new Map<number, { second: number; at: number }>();
  const endOf = (id: number, b: Bond): number => {
    const far = bridgeEnd.get(id);
    if (far?.second === b.id) return index.get(id)! + far.at;
    const L = labelAt.get(id);
    const i = !L ? 0 : id === b.a1 ? b.beginAttach : id === b.a2 ? b.endAttach : 0;
    const k = L && i ? labelAtomAt(L.label, L.ext, i, joinValence(b), otherIsMetal(doc, b, id), undefined, L.kept) : null;
    return L && k !== null && k < L.n ? L.base + k : index.get(id)!;
  };
  for (const id of order) {
    const drawn = doc.atoms.get(id);
    // (superoxide and the like on a metal, however typed, in its one spelling)
    const a = drawn && labelOnMetal(doc, drawn);
    if (!a || a.attach) return null;
    index.set(id, g.atoms.length);
    if (a.label) {
      // a label inside the group: its own atoms, joined where the label's first atom is
      if (!plain) for (const bid of headDonations(doc, a)) donors.set(bid, id);
      // (a ring carbon that brings the ring its charge, cyclopentadienide's CH or CMe, has no double
      // bond in the ring, as the plain one below)
      const ringQ = ringCarbonCharge(a);
      const ionCharge = Math.abs(ringQ) === 1 && doc.inOddAromaticRing(id) ? ringQ : 0;
      const inner = valenceOfBonds((doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!)
        .filter((b) => !outsideValence(b) && donors.get(b.id) !== id && (id === start || ids.has(b.a1 === id ? b.a2 : b.a1)))
        .map(orderOf), 6, ionCharge);
      // (a contracted label by its own group, whatever nicknames this session has)
      // (less a bond at a later atom of it, which is that atom's, as the molfile writer reads it)
      const read = a.group ? inner : inner - laterJoinValence(doc, id, a.label, inner, (b) => id === start || ids.has(b.a1 === id ? b.a2 : b.a1));
      const inGroup = (b: Bond) => ids.has(b.a1 === id ? b.a2 : b.a1);
      const bridge = id === start || (doc.adj.get(id) ?? []).every((bid) => inGroup(doc.bonds.get(bid)!)) ? labelBridge(doc, a, id === start ? inGroup : undefined) : null;
      if (bridge) bridgeEnd.set(id, bridge);
      // (an ion of a few like atoms, O3−, as drawn everywhere else; its unpaired electron a group's SMILES can't keep)
      const ion = a.group || bridge ? undefined : chargedDiatomic(a.label, inner, a.charge);
      if (ion?.atoms.some((x) => x.rad)) { if (why) why.join = 'radical'; return null; }
      const asRead = bridge?.graph ?? ion ?? atomLabelGraph(a, read, doc.degree(id));
      if (!asRead) return null;
      const lg = a.group || plain ? asRead : givenPairs(asRead, a.label, { files: true, ext: read, sideOn: false, charge: a.charge }) ?? asRead;
      const base = g.atoms.length;
      // (also one with its group kept from the file, where that group is the label read as written)
      // (the same test the molfile writer makes, hydrogens included, so both join a bond at one atom)
      const asWritten = readAsWritten(labelGraph(a.label, read, doc.degree(id)), asRead);
      if (asWritten && lg.atoms.length > 1) labelAt.set(id, { base, label: a.label, ext: inner, n: lg.atoms.length, ...(a.group ? { kept: asRead } : {}) });
      // (the group joins the rest at its first atom: a start label whose bond to the rest meets
      // another of its atoms can't be written from there, so it is refused, not joined wrongly; a
      // dative join too, the N of CH2NH2 on a metal, which would move the donor to the carbon)
      // (and any label in it whose metal's line meets a later donor atom, the N of CH2NH2 on Pt: a
      // lone pair given, which the group has no way to keep)
      if (labelAt.has(id)) {
        for (const bid of doc.adj.get(id) ?? []) {
          const b = doc.bonds.get(bid)!;
          const at = b.a1 === id ? b.beginAttach : b.endAttach;
          // (nor a dative bond drawn at no letter that starts at a later atom, the O of CHOH on Pd: arrowStart)
          if (!at && b.a1 === id && !isOxideBond(doc, b) && arrowStart(doc, b)) { if (why) why.join = 'gives'; return null; }
          if (!at) continue;
          const inside = ids.has(b.a1 === id ? b.a2 : b.a1);
          // (the label's valence with this bond: inner counts it already where it is in the group or the start's own)
          const counted = !outsideValence(b) && (id === start || inside);
          const j = labelJoinAt(a.label, inner + (counted ? 0 : joinValence(b)), at, joinValence(b), otherIsMetal(doc, b, id), a.group ? asRead : null);
          if (j.gives) { if (why) why.join = 'gives'; return null; }
          if (id === start && !inside && j.k !== null && j.k !== 0) { if (why) why.join = 'later'; return null; }
        }
      }
      // (each label's stereo marks with atom numbers of their own, so two of one label aren't mixed up)
      g.atoms.push(...freshSids(lg.atoms));
      labelHeads.set(id, { base, n: lg.atoms.length });
      if (ionCharge && g.atoms[base].hCount === undefined) {
        g.atoms[base].hCount = implicitHydrogens(6, inner + lg.bonds.reduce((t, b) => t + (b.a === 0 || b.b === 0 ? b.order : 0), 0), ionCharge);
      }
      g.bonds.push(...lg.bonds.map((b) => ({ a: b.a + base, b: b.b + base, order: b.order })));
      // (an element's bare symbol that shows fewer hydrogens than the valence rule gives, an N on a
      // methyl, has none, as the molfile writer writes it: [N], not the NH2 a plain N in SMILES means)
      if (!a.group && lg.atoms.length === 1 && lg.atoms[0].hCount === undefined && !lg.atoms[0].dummy
        && shownValence(doc, id, labelWithoutCharge(a.label, a.z), a.z, a.charge + lg.atoms[0].charge) !== undefined) g.atoms[base].hCount = 0;
      // (nor does a radical's bare symbol, the O of CH3O•, gain one for its unpaired electron, which a SMILES can't say)
      else if (!a.group && a.radical && lg.atoms.length === 1 && lg.atoms[0].hCount === undefined && !lg.atoms[0].dummy
        && labelHydrogens(labelWithoutCharge(a.label, a.z), a.z) === 0) g.atoms[base].hCount = 0;
      // the label's own charge and mass number (kept apart from its text: NH3 with a +, a ¹³CH3)
      // go where Expand Label puts them: the charge on its first atom, or a negative one on the
      // atom the molfile writer gives it (CO2 − is the carboxylate's O⁻), the mass number on its
      // first atom
      // (not when the label writes its charge too, NMe3+: the label's own atoms carry it already)
      // (a bond at a later atom of the label is that atom's, not the first's, as the molfile writer counts it)
      const used = lg.atoms.map((_, i) => (i === 0 ? read : 0));
      for (const bid of read < inner && labelAt.has(id) ? doc.adj.get(id) ?? [] : []) {
        const b = doc.bonds.get(bid)!;
        if (!(id === start || ids.has(b.a1 === id ? b.a2 : b.a1)) || !joinsLater(doc, id, a.label, inner, b)) continue;
        used[endOf(id, b) - base] += joinValence(b);
      }
      for (const b of lg.bonds) if (b.order !== 9) { used[b.a] += b.order; used[b.b] += b.order; }
      const own = g.atoms.slice(base);
      // (an ion of like atoms or a metal's oxygens, MnO4 with its − beside it, has its charge on its atoms already)
      // (a label written ligand first and bonded by a later atom, ClPtCH2: the metal's charge, not the Cl's)
      const metalAt = a.charge && labelAt.has(id) ? chargedMetal(a.label, lg, new Set((doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => id === start || ids.has(b.a1 === id ? b.a2 : b.a1)).map((b) => endOf(id, b) - base))) : undefined;
      const at = placeLabelCharge(a.label, own, used, ion ? 0 : a.charge, labelChargeOnRing(doc, a) ? 0 : metalAt, lg.bonds);
      // (a + on an amine's or phosphine's N or P adds a hydrogen to those the text writes, as the molfile writer counts it: NHMe with a + is NH2⁺Me)
      if (at === 0 && a.charge === 1 && !a.group && !a.radical && (own[0].z === 7 || own[0].z === 15) && own[0].hCount !== undefined && own[0].charge === 1) {
        const out = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b)).map(orderOf);
        own[0].hCount = Math.max(own[0].hCount, implicitHydrogens(own[0].z, Math.ceil(used[0] - read + valenceOfBonds(out, 6) - 1e-6), 1));
      }
      if (at >= 0) {
        // (a charge no atom of the label can take, CO2Me with a −, can't be written: refused)
        const max = maxValence(own[at].z, own[at].charge);
        if (max !== undefined && Math.ceil(used[at] - 1e-6) + (own[at].hCount ?? 0) > max) return null;
      }
      // (the mass number only when that atom is the drawn atom's element with none of its own, as
      // the molfile writer and Expand Label put it: not a deuterium's on the O of an OMe typed on it)
      // (on the Sn of H3SnCH2, not its CH2: labelIsotopeAtom)
      const isoAt = a.group ? (labelMarksGoTo(a.z, own[0].z) ? 0 : -1) : labelIsotopeAtom(a.label, a.z, lg.atoms.map((m) => m.z), a.isotope);
      if (a.isotope && isoAt >= 0 && !own[isoAt].iso) own[isoAt].iso = a.isotope;
    } else {
      // Keep the H of an aromatic carbon ion when the small graph assigns double bonds.
      const hCount = a.z === 6 && Math.abs(a.charge) === 1 && doc.inOddAromaticRing(id)
        ? implicitHydrogens(a.z, doc.valenceSum(id), a.charge)
        // (a radical has fewer than a plain C, N or O in SMILES means; valenceSum counts its unpaired electrons)
        : a.radical && hasImplicitH(a.z) ? implicitHydrogens(a.z, doc.valenceSum(id), a.charge) : undefined;
      g.atoms.push({ z: a.z, charge: a.charge, aromatic: false, dummy: a.z === 0, iso: a.isotope || undefined, hCount });
    }
  }
  for (const b of doc.bonds.values()) {
    const donor = donors.get(b.id);
    if (!ids.has(b.a1) || !ids.has(b.a2) || (outsideValence(b) && donor === undefined)) continue;
    const [u, v] = donor === b.a2 ? [b.a2, b.a1] : [b.a1, b.a2];
    g.bonds.push({ a: endOf(u, b), b: endOf(v, b), order: donor === undefined ? orderOf(b) : 9 });
  }
  const joined = (doc.adj.get(start) ?? []).some((bid) => { const b = doc.bonds.get(bid)!; return !ids.has(b.a1 === start ? b.a2 : b.a1); });
  for (const [id, { base, n }] of labelHeads) nameJoins(g, base, n, id === start && joined);
  return g;
}

/**
 * The stereo marks of a label in a group (atoms `base` to `base + n - 1`) that name the bond the label
 * joins by ('ext', at its first atom) given the atom of the group it joins instead. `out`: the label
 * is the group's first and joins the rest of the drawing, so its marks name that bond, and stay. Marks
 * whose bond can't be told (no atom there, or more than one) are taken off, and Contract Label then
 * says the stereo can't be kept.
 */
function nameJoins(g: MiniGraph, base: number, n: number, out: boolean): void {
  const own = (k: number) => k >= base && k < base + n;
  const outer = g.bonds.flatMap((b) => (b.a === base && !own(b.b) ? [b.b] : b.b === base && !own(b.a) ? [b.a] : []));
  if (out && !outer.length) return;
  const to = !out && outer.length === 1 ? sidOf(g.atoms[outer[0]]) : null;
  for (let k = base; k < base + n; k++) {
    const a = g.atoms[k];
    if (a.chiral?.ref.includes('ext')) {
      if (to === null || k !== base) delete a.chiral;
      else a.chiral = { ...a.chiral, ref: a.chiral.ref.map((r) => (r === 'ext' ? to : r)) };
    }
    if (!a.dbl) continue;
    a.dbl = a.dbl.flatMap((d) => {
      const theirs = g.atoms[base].sid === d.to;
      if ((d.mine === 'ext' && (to === null || k !== base)) || (d.theirs === 'ext' && (to === null || !theirs))) return [];
      return [{ ...d, mine: d.mine === 'ext' ? to! : d.mine, theirs: d.theirs === 'ext' ? to! : d.theirs }];
    });
  }
}

/**
 * The graph with its aromatic (1.5) bonds as alternating single and double bonds, or null when no
 * such pattern fits. A nitrogen with two bonds and no hydrogens written (pyridine's N, or pyrrole's
 * NH drawn without its H) is first taken as pyridine-type; where that leaves no Kekulé structure
 * (pyrrole, indole, imidazole), one or two of them are given their H, as a five-membered ring's
 * N gives its lone pair to the ring (Clayden, Organic Chemistry, 2nd ed., ch. 29).
 */
export function kekuleGraph(g: MiniGraph, ext0 = 0): MiniGraph | null {
  const fits = (bonds: { order: number }[]) => !bonds.some((b) => b.order === 1.5);
  // the join to the rest of the drawing is one of the first atom's bonds: an N-linked pyrrole's
  // (pyrrol-1-yl's) N has three bonds with it, so takes neither a double bond nor an H. It is
  // counted as a bond to a stand-in atom, taken off again afterwards.
  const kek = (atoms: MiniAtom[]): MiniBond[] => {
    if (!ext0 || !atoms.length) return kekulize({ atoms, bonds: g.bonds });
    const stand: MiniAtom = { z: 0, charge: 0, aromatic: false, dummy: true };
    return kekulize({ atoms: [...atoms, stand], bonds: [...g.bonds, { a: 0, b: atoms.length, order: 1 }] }).slice(0, g.bonds.length);
  };
  const bonds = kek(g.atoms);
  if (fits(bonds)) return { atoms: g.atoms, bonds };
  const degree: number[] = g.atoms.map((_, i) => (i === 0 && ext0 ? 1 : 0));
  const aromatic = new Set<number>();
  for (const b of g.bonds) {
    degree[b.a]++; degree[b.b]++;
    if (b.order === 1.5) { aromatic.add(b.a); aromatic.add(b.b); }
  }
  const nh = [...aromatic].filter((i) => g.atoms[i].z === 7 && !g.atoms[i].charge && g.atoms[i].hCount === undefined && degree[i] === 2);
  const withH = (hs: number[]): MiniGraph | null => {
    const atoms = g.atoms.map((a, i) => (hs.includes(i) ? { ...a, hCount: 1 } : a));
    const k = kek(atoms);
    return fits(k) ? { atoms, bonds: k } : null;
  };
  for (let i = 0; i < nh.length; i++) {
    const one = withH([nh[i]]);
    if (one) return one;
  }
  for (let i = 0; i < nh.length; i++) for (let j = i + 1; j < nh.length; j++) {
    const two = withH([nh[i], nh[j]]);
    if (two) return two;
  }
  return null;
}

/**
 * SMILES for a small graph, starting at its first atom (aromatic bonds written as double and single),
 * with the stereo marks its labels' own SMILES had (@, @@, / and \\: MiniAtom.chiral and dbl).
 */
export function graphSmiles(whole: MiniGraph, ext0 = 0): string {
  // (coordination bonds, order 9, from a ligand's donor atom `a` to its metal `b`, take no valence
  // and no part in the Kekulé structure: written as SMILES dative bonds, N->[Pt])
  const coord = whole.bonds.filter((b) => b.order === 9);
  const graph = coord.length ? { atoms: whole.atoms, bonds: whole.bonds.filter((b) => b.order !== 9) } : whole;
  // (rings with no Kekulé structure keep their 1.5 bonds, written as single: selectedGroup refuses those)
  const g = kekuleGraph(graph, ext0) ?? graph;
  const bonds = [...(g === graph ? kekulize(graph) : g.bonds), ...coord];
  // bonds each atom makes (the first also makes `ext0` to the rest of the drawing), for the
  // hydrogens an atom written in brackets must show: [13CH3], [NH3+], [SiH3]
  const valence = g.atoms.map((_, i) => (i === 0 ? ext0 : 0));
  for (const b of bonds) if (b.order !== 9) { valence[b.a] += b.order; valence[b.b] += b.order; }
  const nbrs = g.atoms.map(() => [] as { to: number; order: number; bond: number }[]);
  bonds.forEach((b, i) => { nbrs[b.a].push({ to: b.b, order: b.order, bond: i }); nbrs[b.b].push({ to: b.a, order: b.order, bond: i }); });
  const seen = new Set<number>();
  const treeBonds = new Set<number>();
  const parent = g.atoms.map(() => -1);
  // first pass: which bonds close rings (with a list of its own, not a call for each atom: a chain of 2,000 is too deep for that)
  seen.add(0);
  // bounded: each atom is put on the list once, and each turn goes on to an atom's next bond or takes it off
  for (const path = g.atoms.length ? [{ at: 0, next: 0 }] : []; path.length;) {
    const top = path[path.length - 1], n = nbrs[top.at][top.next++];
    if (!n) { path.pop(); continue; }
    if (seen.has(n.to)) continue;
    seen.add(n.to); treeBonds.add(n.bond); parent[n.to] = top.at;
    path.push({ at: n.to, next: 0 });
  }
  const dir = doubleBondMarks({ atoms: g.atoms, bonds }, nbrs, parent, 0);
  const ringNum = new Map<number, number>();
  let nextRing = 1;
  const sym = (i: number): string => {
    const m = g.atoms[i];
    if (m.dummy) return '*';
    const s = SYMBOLS[m.z] ?? '*';
    if (PLAIN.has(s) && !m.charge && !m.iso && m.hCount === undefined) return s;
    const hs = m.hCount ?? implicitHydrogens(m.z, valence[i], m.charge);
    const h = hs ? (hs > 1 ? `H${hs}` : 'H') : '';
    const c = m.charge ? (m.charge > 0 ? '+' : '-') + (Math.abs(m.charge) > 1 ? Math.abs(m.charge) : '') : '';
    const at = chiralMark(g, i, hs, parent[i], nbrs[i].filter((n) => !treeBonds.has(n.bond)).map((n) => n.to), nbrs[i].filter((n) => parent[n.to] === i && treeBonds.has(n.bond)).map((n) => n.to), i === 0);
    return `[${m.iso || ''}${s}${at}${h}${c}]`;
  };
  const bondSym = (o: number, at: number, bond: number) => (o === 2 ? '=' : o === 3 ? '#' : o === 9 ? (bonds[bond].a === at ? '->' : '<-') : '');
  if (!g.atoms.length) return '';
  let out = dir.lead;
  // (what is still to write, the next one last)
  const todo: (string | { at: number; from: number })[] = [{ at: 0, from: -1 }];
  // bounded: each atom is written once, by the bond of the tree that leads to it
  while (todo.length) {
    const next = todo.pop()!;
    if (typeof next === 'string') { out += next; continue; }
    const { at: i, from } = next;
    out += sym(i);
    // ring closures at this atom
    for (const n of nbrs[i]) {
      if (treeBonds.has(n.bond) || n.bond === from) continue;
      let k = ringNum.get(n.bond);
      if (k === undefined) { k = nextRing++; ringNum.set(n.bond, k); out += bondSym(n.order, i, n.bond); }
      out += k > 9 ? `%${k}` : String(k);
    }
    const kids = nbrs[i].filter((n) => treeBonds.has(n.bond) && n.bond !== from);
    for (let j = kids.length - 1; j >= 0; j--) {
      const n = kids[j], branch = j < kids.length - 1;
      if (branch) todo.push(')');
      todo.push({ at: n.to, from: n.bond });
      todo.push((branch ? '(' : '') + (dir.marks.get(`${i}-${n.to}`) ?? '') + bondSym(n.order, i, n.bond));
    }
  }
  return out;
}

/** Whether every atom of a small graph is reached from its first atom by its bonds. */
function oneGraphPiece(g: MiniGraph): boolean {
  if (!g.atoms.length) return true;
  const nbrs = g.atoms.map(() => [] as number[]);
  for (const b of g.bonds) { nbrs[b.a]?.push(b.b); nbrs[b.b]?.push(b.a); }
  const seen = new Set([0]);
  for (const todo = [0]; todo.length;) for (const n of nbrs[todo.pop()!]) if (!seen.has(n)) { seen.add(n); todo.push(n); }
  return seen.size === g.atoms.length;
}

/**
 * Does a drawn-out atom of the group give its lone pair to a metal in the group by an ordinary line that
 * the group's SMILES would count as one more bond, giving it a hydrogen (the P of PMe3, the S of SMe2, the
 * carbene C of an NHC)? Not an N with three bonds of its own (pyridine, NMe3): it has room for no
 * hydrogen, and its line to the metal is read back as the lone pair it is. So does a diazoalkane's N2 label.
 */
function givesMetalPair(doc: Doc, id: number, ids: ReadonlySet<number>): boolean {
  const a = doc.atoms.get(id)!;
  // (a diazoalkane's N2, C=N⁺=N⁻→M)
  const gives = a.label ? labelBridge(doc, a)?.gives : undefined;
  if (gives !== undefined) { const b = doc.bonds.get(gives)!; return ids.has(b.a1 === id ? b.a2 : b.a1); }
  if (a.label) return false;
  const bonds = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b));
  if (!bonds.some((b) => otherIsMetal(doc, b, id) && ids.has(b.a1 === id ? b.a2 : b.a1))) return false;
  // (a carbene carbon between two N, one line to the metal and no other bond: as the molfile writer tells it)
  const off = bonds.filter((b) => !otherIsMetal(doc, b, id));
  if (a.z === 6 && !a.charge && !a.radical && bonds.length === 3 && off.length === 2 && off.every((b) => b.order === 1 && doc.atoms.get(b.a1 === id ? b.a2 : b.a1)?.z === 7)) return true;
  const used = valenceOfBonds(bonds.map((b) => b.order), a.z, a.charge);
  return implicitHydrogens(a.z, doc.valenceSum(id), a.charge) !== implicitHydrogens(a.z, used, a.charge);
}

const HALIDE = /^(?:F|Cl|Br|I)$/;

/**
 * Whether an atom is a boron, aluminum, gallium, indium or thallium with more bonds in the group than its three and its
 * charge stand for: one is a lone pair given to it, the chloride's in a ring of two AlMe2 bridged by Cl, and a
 * SMILES with all of them ordinary bonds is one no program reads. Its bond to the rest of the drawing counts too, save
 * one to an O, N, P or S there that gives it its pair (AlCl3 on an ether), which the label's own bond is read as, and
 * so does a charge typed in the label. A halide between two of them has a bond too many itself, so a ring with one is
 * always refused, whatever charge or bonds the metals have (AlMe2−, AlMe).
 */
function takesPair(doc: Doc, id: number, ids: ReadonlySet<number>): boolean {
  const a = doc.atoms.get(id)!;
  const z = a.label ? atomLabelGraph(a, 1)?.atoms[0]?.z ?? metalZ(a) : a.z;
  if (!GROUP_13.has(z)) return false;
  const lines = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b)), far = lines.map((b) => (b.a1 === id ? b.a2 : b.a1));
  if (!far.some((k) => ids.has(k))) return false;
  const bridging = far.some((k) => { const x = doc.atoms.get(k)!; return ids.has(k) && x.charge !== 1 && HALIDE.test(x.label || SYMBOLS[x.z]) && (doc.adj.get(k) ?? []).filter((bid) => !outsideValence(doc.bonds.get(bid)!)).length > 1; });
  const charge = a.charge + (a.label ? atomLabelGraph(a, lines.length)?.atoms[0]?.charge ?? 0 : 0);
  const given = far.filter((k) => { const x = doc.atoms.get(k)!; return !ids.has(k) && !x.charge && (x.label ? !x.group && labelDonates(x.label, doc.degree(k) - 1) : [7, 8, 15, 16].includes(x.z) && (doc.adj.get(k) ?? []).map((bid) => doc.bonds.get(bid)!).reduce((n, b) => n + (outsideValence(b) ? 0 : b.order), 0) > (lowestValence(x.z) ?? 0)); }).length;
  return bridging || lines.length - given + labelBondsAt(a) - 3 + Math.min(0, charge) > 0;
}

/**
 * The selected atoms as a group: the atom joined to the rest of the drawing (by exactly one bond)
 * and the group's SMILES from there; null with the reason when the selection isn't one group.
 */
export function selectedGroup(doc: Doc, ids: Iterable<number>): { start: number; smiles: string; outside: number | null } | { error: string } {
  const set = new Set([...ids].filter((id) => doc.atoms.has(id) && !doc.atoms.get(id)!.attach));
  if (!set.size) return { error: 'Select the atoms of the group first.' };
  // a dative, hydrogen or ionic bond inside the group isn't in its SMILES (no valence of its own),
  // so the label would lose it, and an atom joined only by one would be left out and then deleted
  // (and a quadruple bond, a Mo–Mo or Re–Re one: OpenSMILES writes it "$", but the group's SMILES here is made and
  // read back with bond orders up to triple only, so the label would make it single and Expand Label couldn't bring it back)
  for (const b of doc.bonds.values()) {
    if (!set.has(b.a1) || !set.has(b.a2)) continue;
    if (outsideValence(b)) return { error: 'The group has a dative, hydrogen, ionic or partial bond inside it, which a label can\'t keep. Select a group joined by ordinary bonds.' };
    if (b.order === 4) return { error: 'The group has a quadruple bond inside it, which a label can\'t keep. Leave the group drawn out.' };
  }
  // where it joins: one bond out of the selection, or a wavy attachment point
  const out: { inside: number; outside: number }[] = [];
  for (const id of set) for (const n of doc.neighbors(id)) if (!set.has(n.id)) out.push({ inside: id, outside: n.id });
  // (a bond to the middle of the group's atoms, a metal's to an η⁶ ring: the point it goes to may not be selected)
  for (const id of set) for (const c of doc.centresOf.get(id) ?? []) {
    if (doc.neighbors(c).some((n) => !set.has(n.id))) return { error: 'The group is bonded through the middle of its atoms (a hapto bond), which a label can\'t keep. Leave the group drawn out.' };
  }
  if (out.length > 1) return { error: 'The group joins the rest of the structure by more than one bond. Select a group that hangs off by a single bond.' };
  const start = out[0]?.inside ?? [...set][0];
  // one piece: every selected atom is reached from the join through bonds inside the selection
  // (the SMILES is written from the join, so a separate piece would be left out and then deleted)
  const reached = new Set([start]);
  // (by the bonds groupGraph writes: not dative, hydrogen, ionic or partial ones)
  for (const todo = [start]; todo.length;) {
    const at = todo.pop()!;
    for (const bid of doc.adj.get(at) ?? []) {
      const b = doc.bonds.get(bid);
      const n = b && (b.a1 === at ? b.a2 : b.a1);
      if (b && n !== undefined && !outsideValence(b) && set.has(n) && !reached.has(n)) { reached.add(n); todo.push(n); }
    }
  }
  if (reached.size < set.size) return { error: 'Select the atoms of one group: the selection is in more than one piece.' };
  // (a radical isn't written in the group's SMILES: on another of its atoms it would become a hydrogen)
  for (const id of set) if (id !== start && doc.atoms.get(id)!.radical) return { error: 'An atom of the group other than the one where it joins is a radical, which a label can\'t keep. Draw the group without it, or leave it drawn out.' };
  if ([...set].some((id) => givesMetalPair(doc, id, set) || takesPair(doc, id, set) || ionOnMetal(doc, doc.atoms.get(id)!)?.charge === 0)) return { error: 'A ligand in the group gives a metal its lone pair, which a label can\'t keep. Leave the group drawn out.' };
  const why: { join?: 'later' | 'gives' | 'radical' } = {};
  let g = groupGraph(doc, set, start, why);
  // (a label refused for where a bond meets it, not for its text: says which)
  if (!g && why.join === 'later') return { error: 'The group joins the rest of the structure at a later atom of its first label, so it can\'t be written from there. Use Expand Label on that label first, or leave the group drawn out.' };
  if (!g && why.join === 'gives') return { error: 'A metal\'s line meets a later atom of a label in the group that gives the metal its lone pair, which a label can\'t keep. Leave the group drawn out.' };
  if (!g && why.join === 'radical') return { error: 'An ion in the group has an unpaired electron, which a label can\'t keep. Leave the group drawn out.' };
  if (!g) return { error: 'A label in the group can\'t be read as chemistry.' };
  if (g.atoms.length > MAX_LABEL_ATOMS) return { error: `The group has more than ${MAX_LABEL_ATOMS.toLocaleString('en-US')} atoms, too many for a label. Leave the group drawn out.` };
  // (a label's lone pair given to a metal can't be kept in the group's SMILES: written with ordinary
  // bonds instead, the label's own text deciding its hydrogens, Pt with NH3 or PPh3, as long as that
  // gives the same hydrogens; where it doesn't, the N of en on Pt, the group is refused)
  if (g.bonds.some((b) => b.order === 9)) {
    const flat = groupGraph(doc, set, start, undefined, true);
    if (!flat || groupFormula(flat, 0) !== groupFormula(g, 0)) return { error: 'A label in this group contains a coordination bond that a contracted group cannot keep. Leave the group drawn out.' };
    g = flat;
  }
  // (the graph in one piece too, by its own bonds, coordination ones included as graphSmiles walks
  // them: graphSmiles writes only what it reaches from the group's first atom, so a label read as
  // two pieces would lose one without a word)
  if (!oneGraphPiece(g)) return { error: 'A label in the group can\'t be written as one connected group. Leave the group drawn out.' };
  const join = out[0] ? doc.bondBetween(out[0].inside, out[0].outside) : undefined;
  // an aromatic join (order 1.5) is one bond to the group's first atom, as labelTip counts it
  // (a dative join, a pyridine's N→M, takes none of the group's valence: as for a lone group)
  const ext0 = join && !outsideValence(join) ? (join.order === 1.5 ? 1 : Math.round(join.order)) : 0;
  // an aromatic ring with no single-and-double pattern would be written saturated (review #491)
  if (!kekuleGraph(g, ext0)) {
    const hasN = g.bonds.some((b) => b.order === 1.5 && (g.atoms[b.a].z === 7 || g.atoms[b.b].z === 7));
    return { error: `An aromatic ring in the group can't be written with alternating single and double bonds. Draw its double bonds${hasN ? ' (or label its NH)' : ''} first.` };
  }
  return { start, smiles: graphSmiles(g, ext0), outside: out[0]?.outside ?? null };
}

/**
 * Why Contract Label (or Define Abbreviation) can't fold these atoms into a label without losing
 * their stereochemistry, or null: a wedged or hashed bond at a stereocentre in the group (the
 * label's atom included, as a labelled atom is never a stereocentre), or a double bond with E/Z
 * geometry that has an end in the group. The group's SMILES has no marks for those and the drawn
 * atoms are removed, so either would be lost (the marks of a label in it are kept). These have none to lose: a double bond in a ring of
 * up to seven atoms (cis only; IUPAC 2013 P-93.5.1.4.1), one drawn crossed (E or Z not known), one
 * with two alike groups on an end (=CH2, =C(CH3)2, =CPh2, =CEt2), and an even run of cumulated
 * double bonds (an allene, ketene, isocyanate, azide or carbodiimide: an axis, shown by wedges).
 */
export function groupStereoLoss(doc: Doc, ids: Iterable<number>): string | null {
  const set = new Set([...ids].filter((id) => doc.atoms.has(id)));
  const links = (at: number) => (doc.adj.get(at) ?? []).flatMap((bid) => {
    const b = doc.bonds.get(bid);
    if (!b || outsideValence(b)) return [];
    const n = b.a1 === at ? b.a2 : b.a1;
    const a = doc.atoms.get(n);
    return a ? [{ b, a }] : [];
  });
  const others = (at: number, not: number) => links(at).filter((x) => x.a.id !== not);
  // a group's make-up, atom by atom out from where it starts (null when too big to tell: then
  // taken as different, so the bond is kept as E/Z)
  let budget = 0;
  const sig = (at: Atom, from: number, path: Set<number>): string | null => {
    if (++budget > 2000) return null;
    const head = `${at.z}|${at.label ?? ''}|${at.group ?? ''}|${at.charge}|${at.isotope}|${at.radical ?? ''}`;
    const kids: string[] = [];
    for (const x of others(at.id, from)) {
      if (path.has(x.a.id)) { kids.push(`${x.b.order}~ring`); continue; }
      path.add(x.a.id);
      const k = sig(x.a, at.id, path);
      path.delete(x.a.id);
      if (k === null) return null;
      kids.push(`${x.b.order}${k}`);
    }
    return `${head}(${kids.sort().join(',')})`;
  };
  // an end whose other groups can't tell E from Z: none (=CH2 drawn bare has no others), or two alike groups
  const noEZ = (at: number, not: number) => {
    const o = others(at, not);
    if (!o.length) return true;
    // one hydrogen drawn as an atom and one left to the valence rule (=CH2 with one H drawn): alike
    if (o.length === 1) {
      const end = doc.atoms.get(at), x = o[0].a;
      const plainH = x.z === 1 && !x.label && !x.isotope && !x.charge && !x.radical && doc.degree(x.id) === 1;
      return !!end && plainH && !end.label && !end.radical && implicitHydrogens(end.z, doc.valenceSum(at), end.charge) === 1;
    }
    if (o.length !== 2) return false;
    budget = 0;
    const key = (x: { b: Bond; a: Atom }) => {
      const k = sig(x.a, at, new Set([at, x.a.id]));
      return k === null ? null : `${x.b.order}${k}`;
    };
    const p = key(o[0]), q = key(o[1]);
    return p !== null && p === q;
  };
  // the run of cumulated double bonds this one is in (C=C=C, N=C=O), and its two end atoms
  const cumulated = (b: Bond) => {
    let doubles = 1;
    const ends: number[] = [];
    for (const [at, from] of [[b.a1, b.a2], [b.a2, b.a1]]) {
      let x = at, prev = from;
      for (let k = 0; k < 20; k++) {
        const l = links(x);
        const next = l.length === 2 && l.every((y) => y.b.order === 2) ? l.find((y) => y.a.id !== prev) : undefined;
        if (!next) break;
        doubles++;
        prev = x;
        x = next.a.id;
      }
      ends.push(x, prev);
    }
    return { doubles, ends };
  };
  // the smallest ring the bond is in, by its number of atoms (0: in none); a search over the
  // bond's own structure only
  const ringSize = (b: Bond) => {
    const dist = new Map([[b.a1, 0]]);
    for (let todo = [b.a1]; todo.length;) {
      const next: number[] = [];
      for (const at of todo) for (const x of links(at)) {
        if (x.b.id === b.id || dist.has(x.a.id)) continue;
        if (x.a.id === b.a2) return dist.get(at)! + 2;
        dist.set(x.a.id, dist.get(at)! + 1);
        next.push(x.a.id);
      }
      todo = next;
    }
    return 0;
  };
  // the group as one end of a stereo axis (a biaryl's), whose wedges sit on the other end: the axis
  // is the bond joining it, single, in no ring, between two atoms with double or aromatic bonds
  // (as axialTags finds them); the label would leave the wedges with no axis
  const double = (at: number) => links(at).some((x) => x.b.order === 2 || x.b.order === 1.5);
  // (or a flat N with three single bonds, a lactam's or an indole's)
  const flatN = (at: number) => !double(at) && doc.atoms.get(at)!.z === 7 && !doc.atoms.get(at)!.charge && !doc.atoms.get(at)!.label && (links(at).length === 3 || links(at).length === 2) && links(at).some((x) => double(x.a.id));
  const flat = (at: number) => double(at) || flatN(at);
  // (not an amide's own N–C(=O) bond, which isn't labeled: an acetyl group contracted to Ac leaves the axis to the N's ring)
  const amide = (n: number, c: number) => flatN(n) && !links(c).some((x) => ringSize(x.b) !== 0);
  for (const id of set) for (const x of links(id)) {
    if (set.has(x.a.id) || x.b.order !== 1 || ringSize(x.b) !== 0) continue;
    const told = doc.stereo?.bond(x.b.id);
    // (a labeled axis can end at a flat N, with no double bond of its own)
    const labeled = !!told && /^(?:[RS]a|[PM])$/.test(told);
    if (!labeled && (!flat(id) || !flat(x.a.id) || amide(id, x.a.id) || amide(x.a.id, id))) continue;
    // (a wedge from the far end or the atoms next to it, themselves flat: not a stereocenter's)
    const near = new Set([x.a.id, ...others(x.a.id, id).map((y) => y.a.id)]);
    const wedgeNear = [...near].some((at) => links(at).some((y) => {
      if (y.b.id === x.b.id) return false;
      const sense = stereoSense(y.b);
      if (sense !== 'up' && sense !== 'down') return false;
      const anchor = stereoAnchor(doc, y.b);
      return anchor !== null && near.has(anchor) && flat(anchor);
    }));
    if (wedgeNear || labeled) return 'The group is one end of a stereo axis (atropisomer) shown by wedges, and a label can\'t keep it. Contracting it would lose it: keep the group drawn out.';
  }
  // a label in the group standing for a group with stereo marks in its SMILES (an abbreviation of
  // the person's own, or a contracted label's group, with @ or / and \\): the group's SMILES keeps
  // them (graphSmiles), except where one can't be written from there (a second bond at the centre):
  // then the new label would lose its R/S or E/Z
  const marks = (g: MiniGraph | null) => g?.atoms.reduce((t, x) => t + (x.chiral ? 1 : 0) + (x.dbl?.length ?? 0), 0) ?? 0;
  let had = 0, name = '';
  for (const id of set) {
    const a = doc.atoms.get(id)!;
    if (!a.label) continue;
    const ext = valenceOfBonds((doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b)).map((b) => b.order));
    const n = marks(atomLabelGraph(a, ext));
    if (n && !name) name = a.label;
    had += n;
  }
  if (had) {
    // (a group that can't be written at all is refused by selectedGroup, with its own reason)
    const g = selectedGroup(doc, set);
    if (!('error' in g) && marks(parseSmiles(g.smiles)) < had) return `The label “${name}” in the group has stereochemistry (R/S or E/Z) from its abbreviation, which a new label can't keep. Contracting it would lose it: keep the group drawn out.`;
  }
  // ring-fusion hydrogens shown as a dot or a dash (cis- or trans-decalin): the label would lose them
  for (const id of set) if (doc.atoms.get(id)?.hDot) return 'The group has hydrogens shown as H-Dot or H-Dash, and a label can\'t keep their stereochemistry. Contracting it would lose them: keep the group drawn out.';
  // (a Haworth ring's bold edge is no wedge: its groups show their configuration by standing above or below it)
  const sugars = haworthFaces(doc, set), centres = sugars.length ? possibleStereocentres(doc, set) : null;
  if (sugars.some((h) => [...h.centres.keys()].some((id) => centres!.has(id)))) return 'The group has a ring drawn as a Haworth projection, and a label can\'t keep its stereochemistry. Contracting it would lose it: keep the group drawn out.';
  const checked = new Set<number>();
  for (const id of set) {
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!;
      const sense = stereoSense(b);
      if (sense === 'up' || sense === 'down') {
        const at = stereoAnchor(doc, b);
        if (at !== null && set.has(at)) return 'The group has wedged or hashed bonds, and a label can\'t keep its stereochemistry. Contracting it would lose them: keep the group drawn out.';
      }
      if (b.order === 2 && b.display !== 'wavy' && !checked.has(b.id)) {
        checked.add(b.id);
        const run = cumulated(b);
        // an even run is an axis (allene) or has none (N=C=O), shown by wedges if anything
        if (run.doubles % 2 === 0) continue;
        const [e1, n1, e2, n2] = run.ends;
        if (noEZ(e1, n1) || noEZ(e2, n2)) continue;
        // (a ring of up to seven atoms has its double bond cis; from eight, E or Z: (E)-cyclooctene)
        // (not a "ring" through a metal bonded to both its carbons, an η² alkene; a ring atom with a
        // label, NMe or CMe2, is one atom of the ring, and so is the metal of a metallacycle)
        const eta2 = (x: Atom) => isMetalAtom(x) && [b.a1, b.a2].every((e) => links(x.id).some((y) => y.a.id === e));
        if (run.doubles === 1 && inCisRing(b.a1, b.a2, (x) => links(x).filter((y) => y.b.id !== b.id && !eta2(y.a)).map((y) => y.a.id))) continue;
        return 'The group has a double bond with E/Z geometry, which a label can\'t keep. Contracting it would lose it: keep the group drawn out.';
      }
    }
  }
  return null;
}

/** A graph's SMILES, molecules joined by dots (graphSmiles writes only the molecule of atom 0), atom 0's first. */
export function graphSmilesOf(g: MiniGraph): string {
  const comp = g.atoms.map(() => -1);
  let n = 0;
  for (let i = 0; i < g.atoms.length; i++) {
    if (comp[i] >= 0) continue;
    const stack = [i];
    comp[i] = n;
    while (stack.length) {
      const x = stack.pop()!;
      for (const b of g.bonds) {
        const y = b.a === x ? b.b : b.b === x ? b.a : -1;
        if (y >= 0 && comp[y] < 0) { comp[y] = n; stack.push(y); }
      }
    }
    n++;
  }
  const out: string[] = [];
  for (let k = 0; k < n; k++) {
    const ids = comp.map((c, i) => (c === k ? i : -1)).filter((i) => i >= 0);
    const at = new Map(ids.map((old, i) => [old, i]));
    out.push(graphSmiles({ atoms: ids.map((i) => g.atoms[i]), bonds: g.bonds.filter((b) => at.has(b.a)).map((b) => ({ ...b, a: at.get(b.a)!, b: at.get(b.b)! })) }));
  }
  return out.join('.');
}
