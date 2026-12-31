// The short code of the facts a warning was made from. An ignored warning keeps it, and comes back when it
// is no longer the same: another charge, bond or neighbor, but not a move, a new color, or the new numbers
// atoms get when a file is opened or a structure is pasted. Never made from ids, places or a warning's words.
//
// It is worked out only when a warning is ignored and where something is ignored already.

import type { Atom, Bond, Doc } from '../model';
import { plainText } from '../richtext';
import { hashOf } from '../text/hash';
import type { Finding } from './control';

/** What an atom is. */
const atom = (a: Atom | undefined): string => (a ? [a.z, a.label ?? '', a.charge || 0, a.isotope || 0, a.radical ?? '', a.group ? 1 : 0].join('|') : '');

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
    if (c && f.facts === undefined) parts.push(plainText(c.runs).trim());
  } else parts.push((doc.shapes.get(id)?.repeat ?? '').trim());
  return hashOf(parts.join('\n'));
}
