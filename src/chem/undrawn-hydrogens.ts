// Hydrogens written in a label or left off a carbon, offered while a mechanism arrow is drawn: the B–H bond of
// BH4− an arrow starts from, the H of H2O, NH4+ or EtOH it takes. One picked is drawn as an atom on a bond,
// and its label has one fewer (BH3−, OH, EtO).

import type { Doc } from '../model';
import { isMetalAtom, outsideValence } from '../model';
import type { Vec } from '../geom';
import { add, angleOf, DEG, dist, distToSegment, fromAngle, mul, normAngle, sub } from '../geom';
import type { Measure } from '../editor/arrange';
import { electronsOf, OCTET } from './atom-electrons';
import { labelCharge } from '../label-charge';
import { bondLength, lookFrom, sproutDir, sproutPair } from './chemgeom';
import { elementNumber, hasImplicitH, implicitHydrogens, isMetal } from './elements';
import { hLabel, labelHydrogens, labelWithoutCharge } from './hydrogen-count';
import { hydrogenLook, stereoHydrogens } from './hydrogens';
import { labelGraph, labelLessOneH, labelOverValent } from './labels';
import { arrowFromPair, pairCount, pairMoves, rearrangePairs } from './lone-pairs';
import { isAtomSymbol, isElectrons, isLonePair, pairOwner, pairsOn, pairWay } from './mechanism';

/** An undrawn hydrogen: the atom it is on, and the way its bond would point. */
export interface UndrawnH { atom: number; way: Vec }

/** What the label of an acid or alcohol written as text leaves when its O–H or S–H hydrogen is drawn, or that of an ammonium its N–H: OEt for EtOH, NMe2 for NHMe2+. `side`: where the H is written. */
interface AcidLabel { label: string; z: number; side: -1 | 1; /** How many characters before the O, S or N that carries it. */ at: number; /** The ion it is of has a plus charge. */ plus?: true }

/** The oxyacids whose formula doesn't show which atom the hydrogen is on. */
const OXYACIDS: Record<string, string> = { HNO3: 'ONO2', H2SO4: 'OSO3H', H3PO4: 'OPO3H2', HClO4: 'OClO3', HClO3: 'OClO2', HCO2H: 'OCHO', HCOOH: 'OCHO', 'HC(O)OH': 'OCHO' };
const acids = new Map<string, AcidLabel | null>();

/**
 * How a label's heavy atoms are joined, as text: each atom's element, charge and hydrogens told apart by its neighbors'
 * (Morgan's method, J. Chem. Doc. 1965, 5, 107). Two labels of one molecule give the same, however they are written. Null
 * for one that can't be read. `gains`: atom 0 has one more hydrogen than the label says, the one that was taken off.
 */
function skeleton(label: string, ext: number, gains = false): string | null {
  const g = labelGraph(label, ext);
  if (!g) return null;
  const near = g.atoms.map((_x, i) => g.bonds.flatMap((b) => (b.a === i ? [b.b] : b.b === i ? [b.a] : [])));
  const hydrogens = g.atoms.map((x, i) => (gains && i === 0 ? (x.hCount ?? 0) + 1 : (x.hCount ?? implicitHydrogens(x.z, g.bonds.reduce((n, b) => n + (b.a === i || b.b === i ? b.order : 0), 0), x.charge)) + near[i].filter((k) => g.atoms[k].z === 1).length));
  let is = g.atoms.map((x, i) => `${x.z}${x.generic ?? ''}/${x.charge}/${hydrogens[i]}`);
  // bounded: ten rounds, enough to reach across any group with a name
  for (let k = 0; k < 10; k++) { const names = is.map((x, i) => `${x}(${near[i].filter((o) => g.atoms[o].z !== 1).map((o) => is[o]).sort().join()})`), order = [...new Set(names)].sort(); is = is.map((x, i) => `${x.split('#')[0]}#${order.indexOf(names[i])}`); }
  return is.filter((_x, i) => g.atoms[i].z !== 1).sort().join(' ');
}

/** The groups a label is written from, the last first, each with its atom before its hydrogens: CH2CH3 for CH3CH2, CH2NH2 for H2NCH2. Null where they can't be told apart. */
function turnedRound(label: string): string | null {
  const parts = label.match(/HO2C|HOOC|C6H4|CH?\([^()]*\)\d*|SO2|CO(?=[A-Z])|H\d*[NOS]|\([^()]*\)\d*|C(?:(?:H|F|Cl|Br|I)\d*)+|[NOS](?:H\d*)?|[A-Z][a-z]*\d*/g) ?? [];
  if (parts.length > 40 || parts.join('') !== label) return null;
  return parts.reverse().map((x) => (/^HO(?:2|O)C$/.test(x) ? 'CO2H' : x.replace(/^(H\d*)([NOS])$/, '$2$1'))).join('');
}

/**
 * The N–H of an ammonium ion with groups, or the O–H of an oxonium ion, written as one label (NHEt3+, CH3NH3+, CH3OH2+, or NHMe2+ on a
 * bond; `ext`: the valence its bonds take), its charge apart, or null. The hydrogen is one that leaves a whole neutral molecule
 * behind: CH3NH2 of CH3NH3+, and of HOCH2CH2NH3+ HOCH2CH2NH2, never the zwitterion with the N's hydrogens all there.
 */
function cationLabel(t: string, ext: number): AcidLabel | null {
  for (const z of [7, 8]) {
    const x = z === 7 ? 'N' : 'O';
    // (the end of the label first, where its plus is written)
    for (const last of [true, false]) {
      const m = (last ? (z === 7 ? /^(.+?)(?:NH(\d?)|H(\d?)N)$/ : /^(.+?)(?:OH(\d?)|H(\d?)O)$/) : z === 7 ? /^(?:NH(\d?)|H(\d?)N)(?!\d)(.+)$/ : /^(?:OH(\d?)|H(\d?)O)(?!\d)(.+)$/).exec(t);
      if (!m) continue;
      const rest = last ? m[1] : m[3], n = Number((last ? m[2] || m[3] : m[1] || m[2]) || 1), less = hLabel(z, n - 1), base = last ? rest + less : less + rest;
      // (on a bond, the label is joined through that N or O; and without the hydrogen each atom has all its bonds, and no more)
      if (ext && labelGraph(`${t}+`, ext)?.atoms[0]?.z !== z) continue;
      const whole = skeleton(base, ext);
      if (whole === null || labelOverValent(base, ext, 0).length || !labelOverValent(base, ext + 1, 0).length) continue;
      const turned = last ? turnedRound(rest) : null;
      const label = [...(turned && turned !== rest ? [turned] : []), rest].map((y) => less + y).find((y) => labelGraph(y, ext)?.atoms[0]?.z === z && !labelOverValent(y, ext, 0).length && skeleton(y, ext) === whole);
      if (label !== undefined) return { label, z, side: last ? 1 : -1, at: last ? rest.length + (t.endsWith(x) ? t.length - rest.length - 1 : 0) : t.indexOf(x), plus: true };
    }
  }
  return null;
}

/** The O–H or S–H of a molecule written as one label (EtOH, HOAc, TsOH, CH3COOH, H2SO4), or the N–H of an ammonium ion (`plus`), or null. */
function acidLabel(label: string, plus = false, ext = 0): AcidLabel | null {
  const t = label.trim(), key = plus ? `${t}+${ext}` : t, known = acids.get(key);
  if (known !== undefined) return known;
  if (acids.size > 500) acids.clear();
  const found = plus ? cationLabel(t, ext) : oxygenAcid(t);
  acids.set(key, found);
  return found;
}

function oxygenAcid(t: string): AcidLabel | null {
  const last = /^(.+)([OS])H$/.exec(t), acyl = /^(.+)C(?:O2|OO)H$/.exec(t), first = /^H(?!O3S|SO3)([OS].+)$/.exec(t), acylFirst = /^H(?:O2|OO)C(.+)$/.exec(t), sulfonic = /^(.+)SO3H$/.exec(t);
  const both = (x: string) => { const y = turnedRound(x); return y && y !== x ? [y, x] : [x]; };
  // (each label starts with the atom that keeps the bond, as one typed on a bond does)
  const tries: AcidLabel[] = [
    ...(OXYACIDS[t] ? [{ label: OXYACIDS[t], z: 8, side: /H$/.test(t) ? 1 : -1, at: /H$/.test(t) ? t.length - (t.endsWith('O2H') ? 3 : 2) : t.indexOf('O') } as AcidLabel] : []),
    ...(acylFirst ? ['O2C', 'OCO'].map((o) => ({ label: o + acylFirst[1], z: 8, side: -1, at: 1 }) as AcidLabel) : []),
    ...(acyl ? both(acyl[1]).flatMap((x) => ['O2C', 'OCO'].map((o) => ({ label: o + x, z: 8, side: 1, at: t.length - (t.endsWith('O2H') ? 3 : 2) }) as AcidLabel)) : []),
    ...(sulfonic ? both(sulfonic[1]).map((x) => ({ label: `OSO2${x}`, z: 8, side: 1, at: t.length - 3 }) as AcidLabel) : []),
    // (an acid's own hydrogen before that of a hydroxy or mercapto group it has as well: HOCH2CO2H; none from HO3SCH3,
    // whose three O the label reader takes for a chain)
    ...(first ? [{ label: first[1], z: first[1][0] === 'S' ? 16 : 8, side: -1, at: 1 } as AcidLabel] : []),
    ...(last ? both(last[1]).map((x) => ({ label: last[2] + x, z: last[2] === 'S' ? 16 : 8, side: 1, at: t.length - 2 }) as AcidLabel) : []),
  ];
  // (and is a whole molecule, with no room for a bond: not COOH or CH2OH, a group on its own; nor a base, NaOH)
  const whole = !OXYACIDS[t] && labelOverValent(t.replace(/SH$/, 'OH').replace(/^HS/, 'HO'), 1, 0).length && !labelGraph(t, 0)?.atoms.some((x) => isMetal(x.z)) ? skeleton(t, 0) : null;
  // (the same molecule both on its bond and, once the hydrogen has gone, on its own: O2CCH3 is an acetate only on a bond)
  const same = (x: AcidLabel) => OXYACIDS[t] === x.label || whole !== null && [0, 1].every((ext) => skeleton(x.label, ext, true) === whole);
  return tries.find((x) => labelGraph(x.label, 1)?.atoms[0]?.z === x.z && same(x) && !labelOverValent(x.label, 1, 0).length) ?? null;
}

/** The acid a label with no bonds is, or the ammonium ion one is, on a bond or not; else null. */
const acidOf = (doc: Doc, id: number): AcidLabel | null => {
  const a = doc.atoms.get(id);
  if (!a?.label || a.group) return null;
  const t = a.label.trim(), ext = doc.degree(id) ? Math.round(doc.valenceSum(id)) : 0;
  // (its charge typed, NHMe2+, or kept as the atom's, as read from a file)
  if (a.charge === 1 && !/[+\-−⁺⁻]\d*$/.test(t)) return acidLabel(t, true, ext);
  if (a.charge) return null;
  const own = ext ? null : acidLabel(t);
  if (!/[^+]\+$/.test(t)) return own;
  // (an amino acid's ion gives its CO2H hydrogen, pKa 2.35 of glycine's against 9.78: CRC Handbook of Chemistry and Physics)
  if (own?.z === 8 && /HO2C|HOOC|CO2H|COOH/.test(t)) return own;
  // (else, for HOCH2CH2NMe3+, its O–H; not where a nitrogen with a hydrogen can't be told how to write, HOCH2CH2NHMe2+)
  return acidLabel(t.slice(0, -1), true, ext) ?? (own?.z === 8 && /NH|HN/.test(t) ? null : own);
};

/** Where the atom an undrawn hydrogen is on is written: at the atom, except in a label written from its far end (the O of EtOH, or of a typed H2O). */
export function originOf(doc: Doc, m: Measure, id: number): Vec {
  const a = doc.atoms.get(id)!;
  if (!a.label || doc.degree(id)) return { x: a.x, y: a.y };
  const t = a.label.trim(), boxes = m.atomBoxes(a), at = acidOf(doc, id)?.at ?? /^H\d*(?=[A-Z])/.exec(t)?.[0].length ?? 0;
  if (!at || !boxes.length) return { x: a.x, y: a.y };
  // (a label is measured in pieces, each letters or digits: the piece that character is in)
  let piece = -1, n = 0;
  for (const p of t.match(/[A-Z][a-z]*|\d+|./g) ?? []) { if (n > at) break; piece++; n += p.length; }
  const b = boxes[Math.min(Math.max(piece, 0), boxes.length - 1)];
  return { x: (b.x1 + b.x2) / 2, y: a.y };
}

/** How many hydrogens an atom has that aren't drawn as atoms and could be (0 for a metal, or a label that can't be read). */
export function undrawnCount(doc: Doc, id: number): number {
  const a = doc.atoms.get(id);
  if (!a || a.multi || a.attach || a.z === 1 && !a.label || a.isotope && a.label) return 0;
  if ((doc.adj.get(id) ?? []).some((b) => outsideValence(doc.bonds.get(b)!))) return 0;
  if (!a.label) return hasImplicitH(a.z) && !isMetalAtom(a) ? electronsOf(doc, id)?.h ?? 0 : 0;
  const less = a.group ? null : labelLessOneH(a.label, a.z);
  // (NHBoc on its own is a group too)
  if (!less || less.group && !doc.degree(id)) return acidOf(doc, id) ? 1 : 0;
  if (less.group) return 1;
  const z = labelZ(a.label, a.z);
  return labelHydrogens(labelWithoutCharge(a.label.trim(), z), z) ?? 0;
}

/** The element a label of one atom and its hydrogens is of (a typed H2N is kept under its first letter). */
const labelZ = (label: string, z: number): number => (z === 1 ? elementNumber(/^H\d*([A-Z][a-z]?)/.exec(label.trim())?.[1] ?? 'H') ?? 1 : z);

/** Whether an atom with undrawn hydrogens is a carbon, whose C–H bonds are offered only once the pointer has rested on it. */
export function isCarbonH(doc: Doc, id: number): boolean {
  const a = doc.atoms.get(id);
  return !!a && (a.label ? !acidOf(doc, id) && labelZ(a.label, a.z) === 6 : a.z === 6);
}

/** Whether an arrow can take electrons from this atom only by a bond to hydrogen: it has no lone pair, nor a plus charge (BH4−, its minus circled or not, AlH4−, BH3; not NH4+). */
export function onlyBondsToGive(doc: Doc, id: number): boolean {
  const a = doc.atoms.get(id);
  if (!a || a.charge > 0 || /\+$/.test(a.label?.trim() ?? '') || (a.radical ?? null) !== null) return false;
  return !isCarbonH(doc, id) && !acidOf(doc, id) && undrawnCount(doc, id) > 0 && !pairCount(doc, id) && !pairsOn(doc, id).some((s) => isElectrons(s) && s.symbol !== 'CircleMinus');
}

/** Whether an arrow's electrons go to this atom's hydrogen rather than to the atom, which has no room for them (H2O, NH4+; not BH3). */
export function givesProton(doc: Doc, id: number): boolean {
  const a = doc.atoms.get(id);
  if (!a || isCarbonH(doc, id) || !undrawnCount(doc, id)) return false;
  const x = electronsOf(doc, id);
  if (x) return x.nb + 2 * (x.bonds + x.h) >= 8 || !OCTET.has(a.z);
  return !!acidOf(doc, id) || [7, 8, 9, 16, 17, 35, 53].includes(labelZ(a.label ?? '', a.z));
}

const between = (a: number, b: number): number => { const g = normAngle(a - b); return Math.min(g, 2 * Math.PI - g); };

/**
 * The ways an atom's undrawn hydrogens point when they are drawn, clear of its bonds and of `pairs` (the ways of
 * the lone pairs offered on it); with `toward`, the one an arrow comes from first.
 */
export function undrawnWays(doc: Doc, m: Measure, id: number, toward?: Vec, pairs: readonly Vec[] = []): Vec[] {
  const n = undrawnCount(doc, id), a = doc.atoms.get(id)!;
  if (!n) return [];
  const from = originOf(doc, m, id), L = bondLength(doc, a), own = doc.neighbors(id), bonds = own.map((o) => angleOf(sub(o, a)));
  if (!bonds.length) {
    // (on its own: the first to the left or right, whichever the arrow comes from, or where the label has it)
    const acid = acidOf(doc, id), left = toward ? toward.x < 0 : acid ? acid.side < 0 : n === 1 && a.label !== null && /^H/.test(a.label.trim());
    const steps = n === 1 ? [0] : n === 2 ? [0, 109.5] : n === 3 ? [0, 120, 240] : [0, 90, 180, 270];
    return steps.map((d) => fromAngle((left ? Math.PI : 0) + d * DEG * (left ? 1 : -1)));
  }
  const orders = (doc.adj.get(id) ?? []).map((b) => doc.bonds.get(b)!.order);
  let ways: number[];
  if (bonds.length === 1) ways = orders[0] === 3 ? [bonds[0] + Math.PI] : [120, 240, ...(n > 2 ? [180] : [])].map((d) => bonds[0] + d * DEG);
  else if (n === 1) ways = (((x) => (x.length ? x.map((h) => h.way) : [sproutDir(doc, id)]))(stereoHydrogens(doc, id))).map(angleOf);
  else ways = sproutPair(doc, id).map(angleOf);
  // (a lone pair an arrow starts from, or one put there by hand, keeps its place)
  const held = [...pairs, ...pairsOn(doc, id).filter((s) => isLonePair(s) && (arrowFromPair(doc, s) || !pairMoves(doc, m, s))).map((s) => pairWay(doc, m, id, s))].map(angleOf);
  const near = doc.atomsNear(a, 2 * L).filter((o) => o.id !== id && !own.some((x) => x.id === o.id));
  const first = bonds.length === 1 && !toward ? angleOf(sproutDir(doc, id)) : null;
  const score = (t: number, i: number) => {
    const at = add(from, fromAngle(t, L));
    return 3 * held.filter((h) => between(h, t) < 40 * DEG).length + near.reduce((sum, o) => sum + 3 * Math.max(0, 1 - dist(o, at) / (0.6 * L)), 0)
      + (toward ? between(t, angleOf(toward)) / Math.PI : 0) + 0.01 * i - (first !== null && between(first, t) < DEG ? 0.02 : 0);
  };
  return ways.map((t, i) => ({ t, off: score(t, i) })).sort((x, y) => x.off - y.off).slice(0, n).map((x) => fromAngle(x.t));
}

/** Of these ways, the one nearest square to `to`, the upper of two: an arrow from the middle of that bond has an open side to leave from. */
export function acrossWay(ways: readonly Vec[], to: Vec): Vec {
  const n = Math.hypot(to.x, to.y) || 1, off = (w: Vec) => Math.abs(w.x * to.x + w.y * to.y) / n + 0.1 * (1 + w.y);
  return ways.reduce((best, w) => (off(w) < off(best) - 1e-9 ? w : best));
}

/** Where an undrawn hydrogen is, once drawn. */
export const undrawnAt = (doc: Doc, m: Measure, h: UndrawnH): Vec => add(originOf(doc, m, h.atom), mul(h.way, bondLength(doc, doc.atoms.get(h.atom)!)));

/** How far `p` is from an undrawn hydrogen's letter, or a little farther than that from the outer part of its bond, in bond lengths. */
export function offUndrawn(doc: Doc, m: Measure, h: UndrawnH, p: Vec): number {
  const from = originOf(doc, m, h.atom), L = bondLength(doc, doc.atoms.get(h.atom)!), at = undrawnAt(doc, m, h);
  return Math.min(dist(p, at) / L, distToSegment(p, add(from, mul(h.way, 0.4 * L)), at) / L + 0.1);
}

/** Draws an undrawn hydrogen as an atom on a bond, taking it out of its label. Inside an edit. Gives the hydrogen and its bond. */
export function drawUndrawnH(doc: Doc, m: Measure, h: UndrawnH): { h: number; bond: number } | null {
  const a = doc.atoms.get(h.atom);
  const count = undrawnCount(doc, h.atom);
  if (!a || !count) return null;
  const loose = pairsOn(doc, a.id).filter((s) => isLonePair(s) && pairMoves(doc, m, s)).map((s) => s.id);
  const acid = acidOf(doc, a.id), look = lookFrom(doc, a), from = originOf(doc, m, a.id), at = undrawnAt(doc, m, h);
  // (its letters stay where they are: the atom goes to the O of EtOH)
  if (from.x !== a.x) doc.updateAtom(a.id, { x: from.x });
  if (acid) doc.updateAtom(a.id, { label: acid.label, z: acid.z, ...(acid.plus ? { charge: 1 } : {}), fileLabel: false, hByRule: undefined });
  else if (a.label) doc.updateAtom(a.id, { ...lessOneH(doc, a.id), fileLabel: false, hByRule: undefined });
  // (one typed on its own keeps the hydrogens it was typed with: NH2 is not made ammonia by its bond, addBond)
  if (a.asTyped) doc.updateAtom(a.id, { asTyped: undefined });
  const made = doc.addAtom(at.x, at.y, 1, look.atom);
  // (an H-Dot's or a stereocentre's hydrogen on its wedge, as Show Explicit Hydrogens draws it)
  const display = hydrogenLook(doc, a, count, h.way);
  const bond = doc.addBond(a.id, made.id, 1, display, look.bond);
  if (a.hDot) doc.updateAtom(a.id, { hDot: undefined });
  if (loose.length) rearrangePairs(doc, m, a.id, new Set(loose));
  return { h: made.id, bond: bond.id };
}

/**
 * A labelled atom's label and element with one hydrogen fewer: no label where the atom's own would say the same (OH), else its
 * element first (NH). A charge typed in the label (NH4+) becomes the atom's, which an arrow changes.
 */
function lessOneH(doc: Doc, id: number): { label: string | null; z: number; charge: number } {
  const a = doc.atoms.get(id)!, t = a.label!.trim(), z = labelZ(t, a.z), bare = labelWithoutCharge(t, z), own = labelHydrogens(bare, z);
  const typed = labelCharge(t), charge = a.charge || typed;
  // (taken off the whole label, sign and all, as the hydrogen was offered: NMe2 of NHMe2+)
  if (own === null) { const less = labelLessOneH(t, a.z)!.label; return { label: typed ? labelWithoutCharge(less, a.z) : less, z: a.z, charge }; }
  return { label: hasImplicitH(z) && implicitHydrogens(z, doc.valenceSum(id) + 1, charge) === own - 1 ? null : hLabel(z, own - 1), z, charge };
}

/** The atom a hit is on: itself, or that of its lone pair or charge. */
export const restsOn = (doc: Doc, hit: { kind: string; id: number } | null | undefined): number | null =>
  hit?.kind === 'atom' ? hit.id : hit?.kind === 'shape' && isAtomSymbol(doc.shapes.get(hit.id)) ? pairOwner(doc, doc.shapes.get(hit.id)!) : null;
