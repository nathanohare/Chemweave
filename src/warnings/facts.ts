// The short code of the facts a warning was made from. An ignored warning keeps it, and comes back when it
// is no longer the same: another charge, bond or neighbor, but not a move, a new color, or the new numbers
// atoms get when a file is opened or a structure is pasted. Never made from ids, places or a warning's words.
//
// It is worked out only when a warning is ignored and where something is ignored already.

import type { Atom, Bond, Doc } from '../model';
import { SYMBOLS, elementNumber } from '../chem/elements';
import { labelWithoutCharge } from '../chem/hydrogen-count';
import { chargeBeside, labelCharge } from '../label-charge';
import { chemText } from '../chem/species';
import { hashOf } from '../text/hash';
import type { Finding } from './control';
import { bracketCode } from './repeat-bracket';

/**
 * What an atom is, the same however a file writes it: by the text of its label and not the element kept with one
 * (OMe has O when typed and C when opened), an element with only hydrogens written on it as that element (NH2, OH),
 * and a charge the label writes as the atom's (NH3+ opens as N with +1).
 */
function atom(a: Atom | undefined): string {
  if (!a) return '';
  const heavyH = a.label === 'D' || a.label === 'T', bare = a.label ? labelWithoutCharge(a.label.trim(), 0) : '';
  const alone = /^(?:H\d*)?([A-Z][a-z]?)(?:H\d*)?$/.exec(bare)?.[1], z = alone === undefined ? undefined : elementNumber(alone);
  const what = heavyH ? 'H' : !a.label ? SYMBOLS[a.z] : z !== undefined ? SYMBOLS[z] : bare;
  return [what, chargeBeside(a) + labelCharge(a.label), a.isotope || (a.label === 'D' ? 2 : a.label === 'T' ? 3 : 0), a.radical ?? '', a.group ? 1 : 0].join('|');
}

/** How a bond is drawn, where that says something of its electrons, and of its stereochemistry only where a warning is about that. */
const KIND: Partial<Record<Bond['display'], string>> = { dative: 'd', ionic: 'i', hydrogen: 'h' };
const WEDGE: Partial<Record<Bond['display'], string>> = { wedge: 'w', hollowWedge: 'w', hashWedge: 'n', wavy: 'v', wavyWedge: 'v' };
const bond = (b: Bond, wedges = false): string => `${b.order}${KIND[b.display] ?? (wedges ? WEDGE[b.display] : undefined) ?? ''}`;

/** An atom with its bonds and what they lead to. */
function around(doc: Doc, a: Atom | undefined, wedges = false): string {
  if (!a) return '';
  const to = (doc.adj.get(a.id) ?? []).map((id) => { const b = doc.bonds.get(id)!; return `${bond(b, wedges)}${b.display === 'dative' ? (b.a1 === a.id ? '>' : '<') : ''}~${atom(doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1))}`; });
  return `${atom(a)}(${to.sort().join(',')})`;
}

/** The code of a warning's facts: on an atom, a bond, a text box or a shape of the drawing. */
export function factsCode(doc: Doc, kind: 'atom' | 'bond' | 'caption' | 'shape', id: number, f: Finding): string {
  if (kind === 'shape' && !f.ring && !f.with) return bracketCode(doc.shapes.get(id), f.facts);
  const parts: string[] = [f.facts ?? ''];
  if (f.ring) {
    const atoms = new Set(f.ring.flatMap((x) => { const b = doc.bonds.get(x); return b ? [b.a1, b.a2] : []; }));
    parts.push([...atoms].map((x) => around(doc, doc.atoms.get(x))).sort().join(';'));
  } else if (f.with) {
    // (where it is drawn is what is wrong: what it is and what it is on, not what it is joined to)
    parts.push(atom(doc.atoms.get(id)), f.with.map((x) => atom(doc.atoms.get(x))).sort().join(';'));
  } else if (kind === 'atom') parts.push(around(doc, doc.atoms.get(id), f.type === 'structure.label-wedge'));
  else if (kind === 'bond') {
    const b = doc.bonds.get(id);
    if (b) parts.push(bond(b), [around(doc, doc.atoms.get(b.a1)), around(doc, doc.atoms.get(b.a2))].sort().join(';'));
  } else if (kind === 'caption') {
    const c = doc.captions.get(id);
    if (c && f.facts === undefined) parts.push(chemText(c.runs).trim());
  }
  return hashOf(parts.join('\n'));
}
