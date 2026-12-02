// @vitest-environment jsdom
//
// Chem4Word CML round trips (src/io/cml.ts): names kept per molecule, a singlet carbene, large documents.
// Chemistry values, from outside sources:
// - methylene (carbene) :CH2 has a singlet and a triplet state, spinMultiplicity 1 and 3 in the CML
//   schema (xml-cml.org, atom attribute spinMultiplicity; IUPAC Gold Book, "carbene", "singlet state");
// - (R)- and (S)-butan-2-ol are the two enantiomers of CH3CH(OH)CH2CH3 (PubChem CID 12019 and 14133 give
//   two stereoisomers of one formula); ethanol C2H6O (PubChem CID 702).
import { describe, it, expect } from 'vitest';
import { readCml, writeCml } from '../src/io/cml';
import type { Contents } from '../src/model';

const NS = 'xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"';
const doc = (body: string) => `<?xml version="1.0" encoding="utf-8"?><cml:cml ${NS}><c4w:customXmlPartGuid>g1</c4w:customXmlPartGuid>${body}</cml:cml>`;
const atom = (id: number, z: number, x: number, y: number, more: object = {}) => ({ id, x, y, z, label: null, charge: 0, isotope: 0, just: 'auto', ...more });
const bond = (id: number, a1: number, a2: number, order = 1, display = 'solid') => ({ id, a1, a2, order, display, dpos: 'auto' });
const contents = (atoms: object[], bonds: object[]) => ({ atoms, bonds, captions: [], arrows: [], shapes: [] } as unknown as Contents);
const namesIn = (text: string) => [...text.matchAll(/<cml:molecule id="m\d+">((?:<cml:(?:name|label)[^>]*>[^<]*<\/cml:(?:name|label)>)*)/g)].map((m) => m[1].replace(/<[^>]*>/g, '') || null);

/** A chiral centre with four neighbors, the wedge on the first or the second (mirror images), at an offset. */
const centre = (dx: number, wedgeFirst: boolean) => contents(
  [atom(1, 6, dx, 0), atom(2, 6, dx - 20, 0), atom(3, 8, dx, 20), atom(4, 6, dx + 20, 0), atom(5, 9, dx, -20)],
  [bond(10, 1, 2, 1, wedgeFirst ? 'wedge' : 'solid'), bond(11, 1, 3, 1, wedgeFirst ? 'solid' : 'wedge'), bond(12, 1, 4), bond(13, 1, 5)]);
const merge = (a: Contents, b: Contents): Contents => {
  const off = 100;
  return contents([...a.atoms, ...b.atoms.map((x) => ({ ...x, id: x.id + off }))], [...a.bonds, ...b.bonds.map((x) => ({ ...x, id: x.id + off, a1: x.a1 + off, a2: x.a2 + off }))]);
};
const withNames = (...n: string[]) => doc(n.map((s, i) => `<cml:molecule id="m${i + 1}"><cml:name>${s}</cml:name><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0"/></cml:atomArray></cml:molecule>`).join(''));

describe('CML names and labels per molecule', () => {
  it('keeps each stereoisomer\'s own name through a write and read back', () => {
    const c = merge(centre(0, true), centre(500, false));
    const first = writeCml(c, 'g1');
    // Chem4Word's names go in beside each molecule
    const named = first.replace(/<cml:molecule id="m1">/, '<cml:molecule id="m1"><cml:name>(R)-form</cml:name>').replace(/<cml:molecule id="m2">/, '<cml:molecule id="m2"><cml:name>(S)-form</cml:name>');
    expect(namesIn(writeCml(readCml(named)!, 'g1', named))).toEqual(['(R)-form', '(S)-form']);
    // the molecules in the other order in the drawing: each name follows its own molecule
    const swapped = writeCml(merge(centre(0, false), centre(500, true)), 'g1', named);
    expect(namesIn(swapped)).toEqual(['(S)-form', '(R)-form']);
  });
  it('keeps the label of each of two identical molecules, in order', () => {
    const one = contents([atom(1, 6, 0, 0), atom(2, 8, 20, 0)], [bond(3, 1, 2)]);
    const c = merge(one, one);
    const old = writeCml(c, 'g1').replace('<cml:molecule id="m1">', '<cml:molecule id="m1"><cml:label>first</cml:label>').replace('<cml:molecule id="m2">', '<cml:molecule id="m2"><cml:label>second</cml:label>');
    expect(namesIn(writeCml(readCml(old)!, 'g1', old))).toEqual(['first', 'second']);
    // a molecule added later takes no label from them
    const three = writeCml(merge(c, one).atoms.length ? contents([...c.atoms, atom(201, 6, 800, 0), atom(202, 8, 820, 0)], [...c.bonds, bond(203, 201, 202)]) : c, 'g1', old);
    expect(namesIn(three)).toEqual(['first', 'second', null]);
  });
});

describe('CML spin states', () => {
  it('reads a singlet carbene back as a singlet', () => {
    const c = contents([atom(1, 6, 0, 0, { radical: 'singlet' })], []);
    const text = writeCml(c, 'g1');
    expect(text).toContain('spinMultiplicity="1"');
    expect(readCml(text)!.atoms[0].radical).toBe('singlet');
  });
  it('reads a triplet carbene and an ordinary carbon with a stated singlet spin of one electron pair as before', () => {
    expect(readCml(writeCml(contents([atom(1, 6, 0, 0, { radical: 'triplet' })], []), 'g1'))!.atoms[0].radical).toBe('triplet');
    const plain = readCml(doc('<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="O" x2="20" y2="0" spinMultiplicity="1"/></cml:atomArray><cml:bondArray><cml:bond atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule>'))!;
    expect(plain.atoms[1].radical).toBeUndefined();
  });
});

describe('CML large documents', () => {
  it('writes and reads two thousand molecules in a time that grows in step with their number', () => {
    const n = 2000;
    const atoms: object[] = [], bonds: object[] = [];
    for (let i = 0; i < n; i++) { atoms.push(atom(2 * i + 1, 6, i * 40, 0), atom(2 * i + 2, 8, i * 40 + 20, 0)); bonds.push(bond(100000 + i, 2 * i + 1, 2 * i + 2)); }
    const c = contents(atoms, bonds);
    const t0 = performance.now();
    const old = writeCml(c, 'g1');
    const back = readCml(old)!;
    const again = writeCml(back, 'g1', old);
    const ms = performance.now() - t0;
    expect(back.atoms.length).toBe(2 * n);
    expect(again.split('<cml:molecule ').length - 1).toBe(n);
    expect(ms).toBeLessThan(4000);
  });
  it('writes one large molecule over its earlier CML in a time that grows in step with its size', () => {
    const n = 12000;
    const atoms = Array.from({ length: n }, (_, i) => `<cml:atom id="a${i}" elementType="C" x2="${i * 20}" y2="0"/>`).join('');
    const bonds = Array.from({ length: n - 1 }, (_, i) => `<cml:bond atomRefs2="a${i} a${i + 1}" order="S"/>`).join('');
    const old = doc(`<cml:molecule id="m1"><cml:atomArray>${atoms}</cml:atomArray><cml:bondArray>${bonds}</cml:bondArray></cml:molecule>`);
    const c = readCml(old)!;
    const t0 = performance.now();
    const out = writeCml(c, 'g1', old);
    expect(performance.now() - t0).toBeLessThan(4000);
    expect(out.split('<cml:atom ').length - 1).toBe(n);
  }, 60000);
  it('keeps names for a document of many identical molecules', () => {
    const n = 3000;
    const body = Array.from({ length: n }, (_, i) => `<cml:molecule id="m${i + 1}"><cml:name>n${i}</cml:name><cml:atomArray><cml:atom id="a1" elementType="C" x2="${i * 40}" y2="0"/></cml:atomArray></cml:molecule>`).join('');
    const old = doc(body);
    const t0 = performance.now();
    const out = writeCml(readCml(old)!, 'g1', old);
    expect(performance.now() - t0).toBeLessThan(4000);
    expect(namesIn(out).slice(0, 3)).toEqual(['n0', 'n1', 'n2']);
    expect(namesIn(out)[n - 1]).toBe(`n${n - 1}`);
  });
});

// ---- command line: SD fields with a value for each atom ----
// Ethanol C2H6O, nine atoms (PubChem CID 702; ethanol has 2 C, 6 H and 1 O). The hydrogens are listed
// first, so taking them out would renumber every heavy atom. The per-atom field is a list of nine
// values, one per atom, as PubChem's SD files list MMFF94 partial charges (a count line, then one
// line per atom); the values here are made up, only the atom they sit on matters.
const ETHANOL_ATOMS: [number, number, number, string][] = [
  [2.6, 1.9, 0.3, 'H'], [2.05, 1.35, 0.2, 'O'], [1.52, 0, 0, 'C'], [0, 0, 0.1, 'C'],
  [1.9, -0.5, 0.9, 'H'], [1.9, -0.5, -0.9, 'H'], [-0.4, 1.0, 0.2, 'H'], [-0.4, -0.5, 0.9, 'H'], [-0.4, -0.5, -0.8, 'H'],
];
const ETHANOL_BONDS = [[1, 2], [2, 3], [3, 4], [3, 5], [3, 6], [4, 7], [4, 8], [4, 9]];
const ethanolSd = (fields: string) => ['ethanol', '  test              3D', '', `${String(ETHANOL_ATOMS.length).padStart(3)}${String(ETHANOL_BONDS.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
  ...ETHANOL_ATOMS.map(([x, y, z, s]) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}${z.toFixed(4).padStart(10)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
  ...ETHANOL_BONDS.map(([a, b]) => `${String(a).padStart(3)}${String(b).padStart(3)}  1  0`), 'M  END', fields, '$$$$', ''].join('\n');
const elementsOf = (record: string) => { const n = Number(record.split('\n')[3].slice(0, 3)); return record.split('\n').slice(4, 4 + n).map((l) => l.slice(31, 34).trim()); };

describe('command line: SD fields with a value for each atom', () => {
  it('moves each atom\'s value with it when the record is written with the hydrogens last', async () => {
    const { readDrawings, sdFile } = await import('../src/cli/ops');
    // atom i (1 to 9, as in the record) has the value i/10, listed with its atom number as PubChem lists them
    const charges = '> <PARTIAL_CHARGES>\n9\n' + ETHANOL_ATOMS.map((_, i) => `${i + 1} 0.${i + 1}`).join('\n') + '\n';
    const text = ethanolSd(`${charges}\n> <CAS>\n64-17-5\n`);
    const { drawings } = await readDrawings('e.sdf', new TextEncoder().encode(text));
    const out = sdFile(drawings).data as string;
    const els = elementsOf(out);
    expect(els.slice(0, 3)).toEqual(['O', 'C', 'C']);
    expect(els.slice(3)).toEqual(['H', 'H', 'H', 'H', 'H', 'H']);
    const rows = out.split('> <PARTIAL_CHARGES>\n')[1].split('\n\n')[0].split('\n');
    expect(rows[0]).toBe('9');
    // the O (atom 2), the CH2 carbon (3) and the CH3 carbon (4) first, each with its own value and its new number
    expect(rows.slice(1, 4)).toEqual(['1 0.2', '2 0.3', '3 0.4']);
    // then the six hydrogens (atoms 1, 5, 6, 7, 8, 9), numbered 4 to 9
    expect(rows.slice(4).map((r) => r.split(' ')[0])).toEqual(['4', '5', '6', '7', '8', '9']);
    expect(rows.slice(4).map((r) => r.split(' ')[1]).sort()).toEqual(['0.1', '0.5', '0.6', '0.7', '0.8', '0.9']);
    expect(out).toContain('> <CAS>\n64-17-5');
  });
  it('still takes the hydrogens out of a 3-D record whose fields are not lists of atoms', async () => {
    const { readDrawings, sdFile } = await import('../src/cli/ops');
    const { drawings } = await readDrawings('e.sdf', new TextEncoder().encode(ethanolSd('> <CAS>\n64-17-5\n')));
    expect(elementsOf(sdFile(drawings).data as string)).toEqual(['O', 'C', 'C']);
  });
  it('tells a field with a value for each atom from other fields', async () => {
    const { hasPerAtomFields } = await import('../src/io/molfile-3d');
    expect(hasPerAtomFields('> <Q>\n0.1\n0.2\n0.3\n\n', 3)).toBe(true);
    expect(hasPerAtomFields('> <Q>\n3\n0.1\n0.2\n0.3\n\n', 3)).toBe(true);
    expect(hasPerAtomFields('> <Q>\n0.1 0.2 0.3\n\n', 3)).toBe(true);
    expect(hasPerAtomFields('> <CAS>\n64-17-5\n\n> <NOTE>\none\ntwo\n\n', 3)).toBe(false);
  });
  it('renumbers a list of a value for each atom to a new atom order, and leaves other fields alone', async () => {
    const { renumberPerAtomFields } = await import('../src/io/molfile-3d');
    // new place 0 holds old atom 2, place 1 old atom 0, place 2 old atom 1
    expect(renumberPerAtomFields('> <Q>\na\nb\nc\n\n> <CAS>\n64-17-5\n', 3, [2, 0, 1])).toBe('> <Q>\nc\na\nb\n\n> <CAS>\n64-17-5\n');
    expect(renumberPerAtomFields('> <Q>\n3\n1 a\n2 b\n3 c\n', 3, [2, 0, 1])).toBe('> <Q>\n3\n1 c\n2 a\n3 b\n');
    expect(renumberPerAtomFields('> <Q>\n0.1 0.2 0.3\n', 3, [2, 0, 1])).toBe('> <Q>\n0.3 0.1 0.2\n');
  });
});
