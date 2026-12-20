// @vitest-environment jsdom
//
// Chem4Word CML in Word files (src/io/cml.ts): reading, writing and keeping Chem4Word's names.
// Conventions followed:
// - The CML schema (xml-cml.org schema, cml.org): molecule, atomArray/atom (id, elementType, x2,
//   y2, hydrogenCount: the total number of hydrogens on the atom), bondArray/bond (atomRefs2
//   naming atoms by id, order), name, formula and label; an element type of "R" for a group the
//   structure is joined to.
// - Chem4Word's CML notes (CML.md in its Apache-licensed repository): S/D/T/A bond orders, the
//   c4w namespace and customXmlPartGuid, a molecule's names and formulae as its name and formula
//   children, and molecules nested in a molecule each with their own atom ids (a1, a2…).
// Chemistry values, from outside sources:
// - trimethylphosphine P(CH3)3, no hydrogen on phosphorus (PubChem CID 14113);
// - a bridging chloride (μ-Cl, as in the chloride-bridged dimer [Pd(allyl)Cl]2) holds no hydrogen
//   (IUPAC Red Book 2005, IR-9.2.5.2 on bridging ligands);
// - azide N3 and phenyl C6H5 are groups of several atoms (IUPAC Recommendations 2013, P-62.2.4 and P-29.6);
// - a quadruple bond, as the Re–Re bond of the octachlorodirhenate ion [Re2Cl8]2- (Inorg. Chem.
//   1965, 4, 330);
// - (E)- and (Z)-but-2-ene, CH3CH=CHCH3, the methyls on opposite or the same sides (PubChem CID
//   62695 and 5287573).
// Structures are made up here in code.

import { describe, it, expect } from 'vitest';
import { readCml, writeCml, cmlGuid } from '../src/io/cml';
import type { Contents } from '../src/model';

const NS = 'xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"';
const doc = (body: string) => `<?xml version="1.0" encoding="utf-8"?><cml:cml ${NS}><c4w:customXmlPartGuid>g1</c4w:customXmlPartGuid>${body}</cml:cml>`;
const atom = (id: number, z: number, x: number, y: number, more: object = {}) => ({ id, x, y, z, label: null, charge: 0, isotope: 0, just: 'auto', ...more });
const bond = (id: number, a1: number, a2: number, order = 1, display = 'solid') => ({ id, a1, a2, order, display, dpos: 'auto' });
const contents = (atoms: object[], bonds: object[]) => ({ atoms, bonds, captions: [], arrows: [], shapes: [] } as unknown as Contents);
const atomsOf = (text: string) => [...text.matchAll(/<cml:atom [^>]*>/g)].map((m) => m[0]);
const attr = (tag: string, name: string) => {
  const at = tag.indexOf(` ${name}="`);
  if (at < 0) return null;
  const from = at + name.length + 3;
  return tag.slice(from, tag.indexOf('"', from));
};

describe('reading CML with atoms that have no 2-D place', () => {
  it('does not read the structure at all (Word keeps Chem4Word\'s picture and CML), and never bonds across molecules', () => {
    // two sibling molecules with their own ids a1, a2; the second molecule's a1 has no x2/y2
    const text = doc('<cml:molecule id="m0">'
      + '<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="O" x2="20" y2="0"/></cml:atomArray><cml:bondArray><cml:bond id="b1" atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule>'
      + '<cml:molecule id="m2"><cml:atomArray><cml:atom id="a1" elementType="N"/><cml:atom id="a2" elementType="C" x2="100" y2="0"/></cml:atomArray><cml:bondArray><cml:bond id="b2" atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule>'
      + '</cml:molecule>');
    expect(readCml(text)).toBeNull();
  });
  it('does not bond to a same-named atom of a sibling molecule when an id is missing from its own', () => {
    const text = doc('<cml:molecule id="m0">'
      + '<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="O" x2="20" y2="0"/></cml:atomArray></cml:molecule>'
      + '<cml:molecule id="m2"><cml:atomArray><cml:atom id="a2" elementType="C" x2="100" y2="0"/></cml:atomArray><cml:bondArray><cml:bond id="b2" atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule>'
      + '</cml:molecule>');
    expect(readCml(text)!.bonds).toEqual([]);
  });
  it('still reads a bond of a parent molecule to a child molecule\'s atom', () => {
    const text = doc('<cml:molecule id="m0"><cml:atomArray><cml:atom id="p1" elementType="C" x2="-20" y2="0"/></cml:atomArray>'
      + '<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0"/></cml:atomArray></cml:molecule>'
      + '<cml:bondArray><cml:bond id="b1" atomRefs2="p1 a1" order="S"/></cml:bondArray></cml:molecule>');
    expect(readCml(text)!.bonds.length).toBe(1);
  });
});

describe('writing CML bond orders', () => {
  it('keeps a quadruple bond quadruple here, and writes it as an order Chem4Word reads, with a note', () => {
    // Chem4Word's bond orders (its Version3 source, Bond.OrderToOrderValue) stop at T: an order
    // of 4 is none it knows, so the bond goes as T with its true order beside it in c4w:order
    const c = contents([atom(1, 75, 0, 0), atom(2, 75, 20, 0)], [bond(3, 1, 2, 4)]);
    const notes: string[] = [];
    const text = writeCml(c, 'g', undefined, (n) => notes.push(n));
    expect(text).toMatch(/ order="T" c4w:order="4"/);
    expect(text).not.toMatch(/ order="4"/);
    expect(readCml(text)!.bonds[0].order).toBe(4);
    expect(notes.length).toBe(1);
    // a plain triple bond has no note, and a CML file's own order="4" still reads as quadruple
    const none: string[] = [];
    writeCml(contents([atom(1, 6, 0, 0), atom(2, 6, 20, 0)], [bond(3, 1, 2, 3)]), 'g', undefined, (n) => none.push(n));
    expect(none).toEqual([]);
    expect(readCml(text.replace(' order="T" c4w:order="4"', ' order="4"'))!.bonds[0].order).toBe(4);
  });
  it('keeps the name of a structure with a quadruple bond saved and opened again', () => {
    const named = (text: string) => text.replace('<cml:molecule id="m1">', '<cml:molecule id="m1"><cml:name>dirhenium</cml:name>');
    const old = named(writeCml(contents([atom(1, 75, 0, 0), atom(2, 75, 20, 0)], [bond(3, 1, 2, 4)]), 'g'));
    expect(namesIn(writeCml(readCml(old)!, 'g', old))).toEqual(['dirhenium']);
  });
});

describe('writing CML atoms', () => {
  it('writes a formula label of several atoms (C6H5, N3) as a group, not as one atom of its first element', () => {
    const c = contents([atom(1, 6, 0, 0), atom(2, 6, 20, 0, { label: 'C6H5' }), atom(3, 7, -20, 0, { label: 'N3' })], [bond(4, 1, 2), bond(5, 1, 3)]);
    const [, ph, az] = atomsOf(writeCml(c, 'g'));
    expect(attr(ph, 'elementType')).toBe('C6H5');
    expect(attr(ph, 'hydrogenCount')).toBeNull();
    expect(attr(az, 'elementType')).toBe('N3');
    expect(attr(az, 'hydrogenCount')).toBeNull();
  });
  it('still writes an element with its hydrogens (NH2, OH) as that element, with its count', () => {
    const c = contents([atom(1, 6, 0, 0), atom(2, 7, 20, 0, { label: 'NH2' }), atom(3, 8, -20, 0, { label: 'OH' })], [bond(4, 1, 2), bond(5, 1, 3)]);
    const [, n, o] = atomsOf(writeCml(c, 'g'));
    expect([attr(n, 'elementType'), attr(n, 'hydrogenCount'), attr(o, 'elementType'), attr(o, 'hydrogenCount')]).toEqual(['N', '2', 'O', '1']);
  });
  it('writes an attachment point as R and leaves a hapto bond\'s middle point out, never as a carbon', () => {
    // a cyclopentadienyl ring on iron through a multicentre point, and an attachment point on the ring
    const ring = [1, 2, 3, 4, 5].map((i) => atom(i, 6, 20 * Math.cos(i * 1.2566), 20 * Math.sin(i * 1.2566)));
    const c = contents([...ring, atom(6, 0, 0, 0, { multi: [1, 2, 3, 4, 5] }), atom(7, 26, 0, -40), atom(8, 0, 40, 0, { attach: 'Wavy' })],
      [bond(11, 1, 2, 2), bond(12, 2, 3), bond(13, 3, 4, 2), bond(14, 4, 5), bond(15, 5, 1), bond(16, 6, 7), bond(17, 1, 8)]);
    const text = writeCml(c, 'g');
    const types = atomsOf(text).map((t) => attr(t, 'elementType'));
    expect(types.filter((t) => t === 'C').length).toBe(5);
    expect(types).toContain('R');
    expect(types).toContain('Fe');
    expect(types.length).toBe(7);
  });
  it('gives no hydrogen to an atom bonded to a metal beyond its valence (PMe3 on nickel, a bridging chloride)', () => {
    const c = contents([
      atom(1, 15, 0, 0), atom(2, 6, -20, 0), atom(3, 6, 0, 20), atom(4, 6, 0, -20), atom(5, 28, 20, 0),
      atom(6, 17, 40, 20), atom(7, 46, 60, 0),
    ], [bond(8, 1, 2), bond(9, 1, 3), bond(10, 1, 4), bond(11, 1, 5), bond(12, 5, 6), bond(13, 6, 7)]);
    const tags = atomsOf(writeCml(c, 'g'));
    const by = (sym: string) => tags.find((t) => attr(t, 'elementType') === sym)!;
    expect(attr(by('P'), 'hydrogenCount')).toBe('0');
    expect(attr(by('Cl'), 'hydrogenCount')).toBe('0');
    expect(tags.filter((t) => attr(t, 'elementType') === 'C').map((t) => attr(t, 'hydrogenCount'))).toEqual(['3', '3', '3']);
  });
});

/** A CML document of but-2-ene molecules, each with its own name, y downward as Chem4Word keeps it. */
const butene = (mols: { name: string; z: boolean; dx: number }[]) => doc(mols.map(({ name, z, dx }, i) => {
  // the double bond a2=a3 level; a1 above it, a4 below it (E) or above it (Z)
  const end = z ? -17.32 : 17.32;
  return `<cml:molecule id="m${i + 1}"><cml:name dictRef="chem4word:Synonym">${name}</cml:name><cml:atomArray>`
    + `<cml:atom id="a1" elementType="C" x2="${dx - 10}" y2="-17.32"/><cml:atom id="a2" elementType="C" x2="${dx}" y2="0"/>`
    + `<cml:atom id="a3" elementType="C" x2="${dx + 20}" y2="0"/><cml:atom id="a4" elementType="C" x2="${dx + 30}" y2="${end}"/>`
    + '</cml:atomArray><cml:bondArray><cml:bond id="b1" atomRefs2="a1 a2" order="S"/><cml:bond id="b2" atomRefs2="a2 a3" order="D"/><cml:bond id="b3" atomRefs2="a3 a4" order="S"/></cml:bondArray></cml:molecule>';
}).join(''));
const namesIn = (text: string) => [...text.matchAll(/<cml:molecule id="m\d+">(?:<cml:name[^>]*>([^<]*)<\/cml:name>)?/g)].map((m) => m[1] ?? null);

describe('keeping Chem4Word\'s names', () => {
  it('keeps each of two molecules of the same chemistry its own name, in order', () => {
    const old = butene([{ name: 'first', z: false, dx: 0 }, { name: 'second', z: false, dx: 200 }]);
    const c = readCml(old)!;
    expect(namesIn(writeCml(c, 'g1', old))).toEqual(['first', 'second']);
  });
  it('drops a name once the double bond is turned from E to Z here', () => {
    const old = butene([{ name: '(E)-but-2-ene', z: false, dx: 0 }]);
    expect(namesIn(writeCml(readCml(old)!, 'g1', old))).toEqual(['(E)-but-2-ene']);
    // the same atoms and bonds, one methyl moved across to the other's side
    const z = readCml(butene([{ name: 'x', z: true, dx: 0 }]))!;
    expect(namesIn(writeCml(z, 'g1', old))).toEqual([null]);
  });
  it('drops a name once a stereocentre is turned into its mirror image', () => {
    // a carbon with a wedge to one group: swapping two other groups' places makes the other enantiomer
    const centre = (swap: boolean, name = 'one') => doc(`<cml:molecule id="m1"><cml:name>${name}</cml:name><cml:atomArray>`
      + '<cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="O" x2="0" y2="-20"/>'
      + `<cml:atom id="a3" elementType="N" x2="${swap ? -17.32 : 17.32}" y2="10"/><cml:atom id="a4" elementType="F" x2="${swap ? 17.32 : -17.32}" y2="10"/>`
      + '</cml:atomArray><cml:bondArray><cml:bond id="b1" atomRefs2="a1 a2" order="S"><cml:bondStereo>W</cml:bondStereo></cml:bond><cml:bond id="b2" atomRefs2="a1 a3" order="S"/><cml:bond id="b3" atomRefs2="a1 a4" order="S"/></cml:bondArray></cml:molecule>');
    const old = centre(false);
    expect(namesIn(writeCml(readCml(old)!, 'g1', old))).toEqual(['one']);
    expect(namesIn(writeCml(readCml(centre(true))!, 'g1', old))).toEqual([null]);
  });
  it('writes kept names in their own namespaces, as well-formed XML', () => {
    const old = butene([{ name: 'x', z: false, dx: 0 }]).replace('<cml:name dictRef="chem4word:Synonym">x</cml:name>',
      '<cml:label xmlns:ex="urn:example" ex:kind="note"><ex:note>kept</ex:note></cml:label><name xmlns="http://www.xml-cml.org/schema">plain</name>');
    const text = writeCml(readCml(old)!, 'g1', old);
    const d = new DOMParser().parseFromString(text, 'application/xml');
    expect(d.getElementsByTagName('parsererror').length).toBe(0);
    expect(d.getElementsByTagNameNS('urn:example', 'note')[0]?.textContent).toBe('kept');
    expect(d.getElementsByTagNameNS('http://www.xml-cml.org/schema', 'label')[0]?.getAttributeNS('urn:example', 'kind')).toBe('note');
    expect(d.getElementsByTagNameNS('http://www.xml-cml.org/schema', 'name')[0]?.textContent).toBe('plain');
  });
});

describe('CML with a DOCTYPE', () => {
  it('refuses entities declared in it, and reads one without them', () => {
    const body = '<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0"/></cml:atomArray></cml:molecule>';
    const bomb = `<?xml version="1.0"?><!DOCTYPE cml:cml [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">]><cml:cml ${NS}><c4w:customXmlPartGuid>&b;</c4w:customXmlPartGuid>${body}</cml:cml>`;
    expect(cmlGuid(bomb)).toBe('');
    expect(readCml(bomb)).toBeNull();
    const plain = `<?xml version="1.0"?><!DOCTYPE cml:cml><cml:cml ${NS}><c4w:customXmlPartGuid>g9</c4w:customXmlPartGuid>${body}</cml:cml>`;
    expect(cmlGuid(plain)).toBe('g9');
    expect(readCml(plain)!.atoms.length).toBe(1);
  });
});

describe('large structures', () => {
  it('writes and reads a 20000-atom chain in linear time', () => {
    const n = 20000;
    const atoms = Array.from({ length: n }, (_, i) => atom(i + 1, i % 7 === 3 ? 8 : 6, i * 14, (i % 2) * 8));
    const bonds = Array.from({ length: n - 1 }, (_, i) => bond(n + i + 1, i + 1, i + 2));
    const t0 = performance.now();
    const text = writeCml(contents(atoms, bonds), 'g');
    const back = readCml(text)!;
    expect(back.atoms.length).toBe(n);
    expect(back.bonds.length).toBe(n - 1);
    expect(performance.now() - t0).toBeLessThan(8000);
  }, 30_000); // (up to 3.1 s on a slow Checks machine, near the 5 s default; only the time limit changed)
});

// Second review of these fixes.
// - Charges written after a label, as the IUPAC Red Book 2005 writes them (IR-3.4.3: the charge
//   number then the sign, Fe3+; a sign alone for a charge of one, NH4+ and O−): the ammonium-type
//   NH3+ is N with three hydrogens (as in the glycine zwitterion, H3N+CH2CO2−, PubChem CID 750),
//   NH2− the amide ion's N with two (IUPAC Red Book IR-6.4.6), O− no hydrogen, Fe3+ iron(3+).
// - Buta-1,2-diene CH2=C=CH–CH3: an allene, its three cumulated carbons in a straight line (IUPAC
//   Gold Book, "allenes" and "cumulenes").

describe('reading CML with nested molecules that use the same atom ids', () => {
  const nested = (innerFirst: boolean) => {
    const outerAtoms = '<cml:atomArray><cml:atom id="a1" elementType="N" x2="0" y2="40"/><cml:atom id="a2" elementType="O" x2="20" y2="40"/></cml:atomArray>';
    const inner = '<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="C" x2="20" y2="0"/></cml:atomArray>'
      + '<cml:bondArray><cml:bond id="b1" atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule>';
    const outerBonds = '<cml:bondArray><cml:bond id="b2" atomRefs2="a1 a2" order="D"/></cml:bondArray>';
    return doc(`<cml:molecule id="m0">${innerFirst ? inner + outerAtoms : outerAtoms + inner}${outerBonds}</cml:molecule>`);
  };
  const pairs = (text: string) => {
    const c = readCml(text)!;
    const z = new Map(c.atoms.map((a) => [a.id, a.z]));
    return c.bonds.map((b) => `${z.get(b.a1)}${b.order === 2 ? '=' : '-'}${z.get(b.a2)}`).sort();
  };
  it('joins each molecule\'s bond to its own atoms when the outer molecule\'s atoms come first', () => {
    expect(pairs(nested(false))).toEqual(['6-6', '7=8']);
  });
  it('joins each molecule\'s bond to its own atoms when the inner molecule comes first', () => {
    expect(pairs(nested(true))).toEqual(['6-6', '7=8']);
  });
  it('still drops an outer bond to an id two inner molecules share', () => {
    const text = doc('<cml:molecule id="m0"><cml:atomArray><cml:atom id="p1" elementType="N" x2="0" y2="40"/></cml:atomArray>'
      + '<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0"/></cml:atomArray></cml:molecule>'
      + '<cml:molecule id="m2"><cml:atomArray><cml:atom id="a1" elementType="C" x2="40" y2="0"/></cml:atomArray></cml:molecule>'
      + '<cml:bondArray><cml:bond id="b1" atomRefs2="p1 a1" order="S"/></cml:bondArray></cml:molecule>');
    expect(readCml(text)!.bonds).toEqual([]);
  });
});

describe('writing CML for a label with a charge', () => {
  it('keeps the hydrogens of NH3+ and NH2−, and none on O− or Fe3+', () => {
    const c = contents([
      atom(1, 6, 0, 0), atom(2, 7, 20, 0, { label: 'NH3+', charge: 1 }), atom(3, 7, -20, 0, { label: 'NH2-', charge: -1 }),
      atom(4, 8, 0, 20, { label: 'O-', charge: -1 }), atom(5, 26, 0, -40, { label: 'Fe3+', charge: 3 }),
    ], [bond(6, 1, 2), bond(7, 1, 3), bond(8, 1, 4)]);
    const tags = atomsOf(writeCml(c, 'g'));
    expect(tags.map((t) => [attr(t, 'elementType'), attr(t, 'hydrogenCount')])).toEqual([
      ['C', '1'], ['N', '3'], ['N', '2'], ['O', '0'], ['Fe', null],
    ]);
  });
});

describe('keeping the name of a structure with atoms in a straight line', () => {
  it('keeps buta-1,2-diene\'s name when the structure is turned, moved and resized', () => {
    const old = doc('<cml:molecule id="m1"><cml:name>buta-1,2-diene</cml:name><cml:atomArray>'
      + '<cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="C" x2="20" y2="0"/>'
      + '<cml:atom id="a3" elementType="C" x2="40" y2="0"/><cml:atom id="a4" elementType="C" x2="50" y2="17.3205"/>'
      + '</cml:atomArray><cml:bondArray><cml:bond id="b1" atomRefs2="a1 a2" order="D"/><cml:bond id="b2" atomRefs2="a2 a3" order="D"/>'
      + '<cml:bond id="b3" atomRefs2="a3 a4" order="S"/></cml:bondArray></cml:molecule>');
    for (const turn of [0.3, 0.7, 1.1, 2.9, 4.4]) {
      const c = readCml(old)!;
      const [cs, sn] = [Math.cos(turn), Math.sin(turn)];
      c.atoms = c.atoms.map((a) => ({ ...a, x: 1.37 * (a.x * cs - a.y * sn) + 113.7, y: 1.37 * (a.x * sn + a.y * cs) - 57.3 }));
      expect(namesIn(writeCml(c, 'g1', old))).toEqual(['buta-1,2-diene']);
    }
  });
});
