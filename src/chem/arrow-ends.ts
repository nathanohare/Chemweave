// Where a curved arrow may start and end. An arrow moves electrons, so it starts at some (a lone
// pair, a bond, or for a fishhook an unpaired electron) and ends where they can go: on an atom, in
// a bond, or in the gap where a bond forms. The curved arrow tools light up and snap to those
// places only (Alt draws an arrow anywhere), and Check Arrows (push-electrons.ts) says what is
// wrong with an arrow that breaks the rules. These are rules for one arrow on its own: whether a
// set of arrows leaves every atom with an octet is for Check Arrows, as an arrow drawn first may
// need the next one to make room for it.

import type { Atom, Doc } from '../model';
import { isMetalAtom, outsideValence } from '../model';
import type { Vec } from '../geom';
import { labelCharge } from '../label-charge';
import { dist } from '../geom';
import { electronsOf, OCTET, valenceElectrons } from './atom-electrons';
import { groupNumber, hasImplicitH, implicitHydrogens, isMetal, valenceOfBonds } from './elements';
import { atomLabelGraph } from './labels';
import { shellOf } from './lone-pairs';
import { arrowRules, isLonePair, pairOwner, sameEnd, unpairedOn, type PushEnd } from './mechanism';

/** The atoms an end is on: an atom, a pair's or sign's atom, a bond's or gap's two. */
function atomsOf(doc: Doc, e: PushEnd): number[] {
  if (e.kind === 'atom') return [e.id];
  if (e.kind === 'gap') return [e.a1, e.a2];
  if (e.kind === 'bond') { const b = doc.bonds.get(e.id); return b ? [b.a1, b.a2] : []; }
  if (e.kind === 'pair') { const s = doc.shapes.get(e.id), o = s ? pairOwner(doc, s) : null; return o === null ? [] : [o]; }
  return [];
}

/** A bond of two (or more) shared electrons that an arrow can take or add to: not a hydrogen, ionic, dative or partial one. */
function sharedBond(doc: Doc, id: number): boolean {
  const b = doc.bonds.get(id);
  return !!b && !outsideValence(b) && b.display !== 'dative';
}

/** Whether a label with its plus typed in it (NH4+, MeNH3+, Na+) has no `k` electrons to give at any of its atoms; false where they can't be told. */
export function typedPlusOnly(doc: Doc, id: number, k: 1 | 2): boolean {
  const a = doc.atoms.get(id);
  if (!a?.label || a.charge || a.group) return false;
  // (its charge raised, or set apart by a space: NH4⁺, NH4 +, Ca²⁺, Ca 2+)
  const label = a.label.trim().replace(/ {0,3}([²³⁴]?)[+⁺]$| {1,3}([2-4])[+⁺]$/, (_all, up?: string, digit?: string) => `${up ? '⁰¹²³⁴'.indexOf(up) : digit ?? ''}+`);
  if (labelCharge(label) <= 0) return false;
  const ext = Math.round(doc.valenceSum(id)), g = atomLabelGraph({ ...a, label }, ext);
  return !!g && g.atoms.every((x, i) => {
    const v = valenceElectrons(x.z);
    // (a cation of groups 1 and 2 has none left, nor has aluminum's; another metal's may)
    if (x.dummy || v === null || isMetal(x.z)) return !x.dummy && (v === 1 || v === 2 || x.z === 13);
    const bonds = valenceOfBonds(g.bonds.filter((b) => b.a === i || b.b === i).map((b) => b.order), x.z) + (i === 0 ? ext : 0);
    return v - x.charge - bonds - (x.hCount ?? (hasImplicitH(x.z) ? implicitHydrogens(x.z, bonds, x.charge) : 0)) < k;
  });
}

/** Whether an atom is a transition metal, whose d electrons a cation of it may still give. */
const givesD = (a: Atom): boolean => { const g = groupNumber(a.z) ?? 0; return isMetalAtom(a) && g >= 3 && g <= 11; };

/**
 * Where an arrow moving `k` electrons (2, or 1 for a fishhook) that is drawn from `e` starts, or
 * null where there are none to move: a plus charge, a bare H⁺, a carbocation, an atom with only
 * bonds. An atom whose electrons can't be told (a label such as Nu or OMe, a metal) is allowed. A
 * drawn minus sign stands for its atom's lone pair, unless arrows may start from a minus charge.
 */
export function startAt(doc: Doc, e: PushEnd, k: 1 | 2): PushEnd | null {
  if (e.kind === 'point') return e;
  if (e.kind === 'gap') return null;
  // (a dative bond can break, its pair going back to the donor)
  if (e.kind === 'bond') return sharedBond(doc, e.id) || doc.bonds.get(e.id)?.display === 'dative' ? e : null;
  if (e.kind === 'pair') {
    const s = doc.shapes.get(e.id);
    if (!s) return null;
    const { symbol } = s;
    if (isLonePair(s) || (symbol === 'Electron' && k === 1)) return e;
    const o = pairOwner(doc, s);
    // (a minus whose atom has only bonds, that of BH4−, is no lone pair)
    if (symbol === 'CircleMinus' && arrowRules.fromMinus) {
      const x = o === null ? null : shellOf(doc, o), a = o === null ? undefined : doc.atoms.get(o);
      // (nor of PF6 or SbF6, or a hydride written from its hydrogens, H4B)
      if (a?.label && /^(?:H4(?:B|Al|Ga)|(?:P|As|Sb|Si)F6)$/.test(a.label.trim())) return null;
      if (!x || x.nb >= k) return e;
      // (nor that of a label's own boron or aluminum, BH4 or BF4; the minus of a CO2 or SO3 is an oxygen's)
      if (a?.label && groupNumber(a.z) === 13) return null;
    }
    return o === null ? (symbol === 'CirclePlus' ? null : e) : startAt(doc, { kind: 'atom', id: o }, k);
  }
  const x = electronsOf(doc, e.id, true), a = doc.atoms.get(e.id);
  // (gone: undone while the arrow was being drawn)
  if (!a) return null;
  if (x) return x.nb - (k === 2 ? unpairedOn(doc, e.id) : 0) >= k ? e : null;
  // (its electrons can't be told: a label or metal is taken to have some, but not with a plus charge, its own or typed (NH4+), unless
  // it is a transition metal, whose d electrons it may give, or the plus is on another atom of the label, choline's N)
  return (a.charge > 0 && !givesD(a)) || typedPlusOnly(doc, e.id, k) ? null : e;
}

/** Can an atom take part in a new bond: it has room in its shell, or a bond that can give way? */
function takesBond(doc: Doc, id: number): boolean {
  const a = doc.atoms.get(id), x = electronsOf(doc, id, true);
  if (!a || !x) return !!a;
  const shell = x.nb + 2 * (x.bonds + x.h) + x.dative;
  if (shell < (a.z <= 2 ? 2 : 8)) return true;
  // (helium, neon and argon make no bond with a full shell; krypton and xenon do)
  if (a.z === 2 || a.z === 10 || a.z === 18) return false;
  if (!OCTET.has(a.z) && a.z !== 1 && a.z !== 17 && a.z !== 35 && a.z !== 53) return true;
  // (a full shell: only by losing a bond, which a lone anion such as Cl⁻ has none of, and an O⁻ would not)
  // (its hydrogens count, though none is drawn: water, H₃O⁺, HBr)
  return a.charge >= 0 && (x.h > 0 || (doc.adj.get(id) ?? []).some((bid) => sharedBond(doc, bid)));
}

/**
 * Where an arrow from `from` that is pointed at `to` ends, or null where its electrons can't go.
 * Pointed at a bond its electrons aren't next to, it ends at an atom of that bond, where a new bond
 * from them would form: the one nearer the pointer (`at`), or without one, nearer the electrons.
 */
export function endAt(doc: Doc, from: PushEnd, to: PushEnd, at?: Vec): PushEnd | null {
  if (to.kind === 'point' || from.kind === 'point') return to;
  if (sameEnd(from, to)) return null;
  const src = atomsOf(doc, from);
  // (electrons on no atom: a lone pair drawn on empty paper can point anywhere)
  if (!src.length) return to;
  if (to.kind === 'atom') {
    if (src.includes(to.id)) return from.kind === 'bond' ? to : null;
    return takesBond(doc, to.id) ? to : null;
  }
  if (to.kind === 'gap') {
    // (a bond forms there: the atom it is made to needs room, as when pointed at itself)
    if (!src.includes(to.a1) && !src.includes(to.a2)) return null;
    return [to.a1, to.a2].every((id) => src.includes(id) || takesBond(doc, id)) ? to : null;
  }
  if (to.kind !== 'bond') return null;
  const b = doc.bonds.get(to.id);
  if (!b) return null;
  if (src.includes(b.a1) || src.includes(b.a2)) return sharedBond(doc, to.id) && b.order < 3 ? to : null;
  const away = (id: number) => at ? dist(doc.atoms.get(id)!, at) : Math.min(...src.map((s) => dist(doc.atoms.get(s)!, doc.atoms.get(id)!)));
  return endAt(doc, from, { kind: 'atom', id: away(b.a1) <= away(b.a2) ? b.a1 : b.a2 });
}
