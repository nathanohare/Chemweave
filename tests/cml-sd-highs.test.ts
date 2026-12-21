// @vitest-environment jsdom
//
// Chem4Word CML round trips (src/io/cml.ts): names kept per molecule, a singlet carbene, large documents.
// Chemistry values, from outside sources:
// - methylene (carbene) :CH2 has a singlet and a triplet state, spinMultiplicity 1 and 3 in the CML
//   schema (xml-cml.org, atom attribute spinMultiplicity; IUPAC Gold Book, "carbene", "singlet state");
// - imidazol-2-ylidene, an N-heterocyclic carbene: a ring carbon between two N with no hydrogen
//   (Arduengo et al., J. Am. Chem. Soc. 1991, 113, 361);
// - ethanol C2H6O (PubChem CID 702), nine atoms with its hydrogens.
import { describe, it, expect } from 'vitest';
import { readCml, writeCml } from '../src/io/cml';
import type { Contents, Doc } from '../src/model';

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
  it('keeps a name only with the same ring stereochemistry, #1425', () => {
    // Synthetic drawing fixtures with four wedge marks spaced three bonds apart.
    const spaced = (faces: number[]) => {
      const at = Array.from({ length: 12 }, (_, i) =>
        atom(i + 1, 6, 30 * Math.cos(i * Math.PI / 6), 30 * Math.sin(i * Math.PI / 6)));
      const edges = at.map((_, i) => bond(30 + i, i + 1, (i + 1) % 12 + 1));
      faces.forEach((face, i) => {
        at.push(atom(13 + i, 17, 60 * Math.cos(i * Math.PI / 2), 60 * Math.sin(i * Math.PI / 2)));
        edges.push(bond(50 + i, 1 + 3 * i, 13 + i, 1, face > 0 ? 'wedge' : 'hashWedge'));
      });
      return contents(at, edges);
    };
    const a = spaced([1, 1, -1, -1]), b = spaced([1, -1, 1, -1]);
    const old = writeCml(a, 'g').replace('<cml:molecule id="m1">', '<cml:molecule id="m1"><cml:name>Example</cml:name>');
    expect(writeCml(a, 'g', old)).toContain('<cml:name>Example</cml:name>');
    expect(writeCml(b, 'g', old)).not.toContain('<cml:name>Example</cml:name>');
  });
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

describe('CML singlet carbenes, only where the valences say so', () => {
  const one = (h: number, extra = '') => doc(`<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0" spinMultiplicity="1" hydrogenCount="${h}"${extra}/></cml:atomArray></cml:molecule>`);
  it('does not read spinMultiplicity 1 as a singlet on a carbon with one hydrogen, or a charged one', () => {
    // :CH2 uses two valences with its pair (IUPAC Gold Book, "carbene"); CH with spin 1 is an ordinary carbon's mark, not a carbene
    expect(readCml(one(2))!.atoms[0].radical).toBe('singlet');
    expect(readCml(one(1))!.atoms[0].radical).toBeUndefined();
    expect(readCml(one(2, ' formalCharge="1"'))!.atoms[0].radical).toBeUndefined();
  });
  it('keeps an N-heterocyclic carbene carbon drawn with aromatic bonds a singlet through a write and read back', () => {
    // imidazol-2-ylidene: C2 between two N in a five-membered ring, a carbene with no hydrogen (Arduengo, J. Am. Chem. Soc. 1991, 113, 361)
    const ring = [atom(1, 6, 0, 0, { radical: 'singlet' }), atom(2, 7, 20, 10), atom(3, 6, 12, 30), atom(4, 6, -12, 30), atom(5, 7, -20, 10)];
    const c = contents(ring, [bond(11, 1, 2, 1.5), bond(12, 2, 3, 1.5), bond(13, 3, 4, 1.5), bond(14, 4, 5, 1.5), bond(15, 5, 1, 1.5)]);
    expect(readCml(writeCml(c, 'g1'))!.atoms.find((a) => a.x === 0 && a.y === 0)!.radical).toBe('singlet');
  });
  it('reads a singlet in a plain CML file (the app\'s other CML reader) only on a carbon with two valences', async () => {
    const { readScene } = await import('../src/io/chem-formats');
    const atomsOf = (text: string) => readScene('cml', text)!.mols[0].atoms;
    const cml = (h: number) => `<cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1"><atomArray><atom id="a1" elementType="C" x2="0" y2="0" spinMultiplicity="1" hydrogenCount="${h}"/></atomArray></molecule></cml>`;
    expect(atomsOf(cml(2))[0].rad).toBe(1);
    expect(atomsOf(cml(1))[0].rad).toBeUndefined();
    // imidazol-2-ylidene drawn with aromatic bonds: the carbene carbon (no hydrogen, two aromatic bonds) is a singlet, an aromatic CH is not
    const ring = (h: number) => `<cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1"><atomArray><atom id="a1" elementType="C" x2="0" y2="0" spinMultiplicity="1" hydrogenCount="${h}"/><atom id="a2" elementType="N" x2="20" y2="10"/><atom id="a3" elementType="C" x2="12" y2="30"/><atom id="a4" elementType="C" x2="-12" y2="30"/><atom id="a5" elementType="N" x2="-20" y2="10"/></atomArray><bondArray>`
      + ['a1 a2', 'a2 a3', 'a3 a4', 'a4 a5', 'a5 a1'].map((r) => `<bond atomRefs2="${r}" order="A"/>`).join('') + '</bondArray></molecule></cml>';
    expect(atomsOf(ring(0))[0].rad).toBe(1);
    expect(atomsOf(ring(1))[0].rad).toBeUndefined();
  });
});

describe('CML large documents', () => {
  it('writes and reads two thousand molecules within a few seconds', () => {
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
  it('writes one large molecule of twelve thousand atoms over its earlier CML within a few seconds', () => {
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

// ---- command line: SD records with data fields ----
// Ethanol C2H6O, nine atoms (PubChem CID 702: 2 C, 6 H, 1 O). The hydrogens are listed first, so
// taking them out or moving them last would renumber every atom. Data fields numbered by atom are
// written in several layouts; the values are made up, only the atoms they are numbered by matter.
const ETHANOL_ATOMS: [number, number, number, string][] = [
  [2.6, 1.9, 0.3, 'H'], [2.05, 1.35, 0.2, 'O'], [1.52, 0, 0, 'C'], [0, 0, 0.1, 'C'],
  [1.9, -0.5, 0.9, 'H'], [1.9, -0.5, -0.9, 'H'], [-0.4, 1.0, 0.2, 'H'], [-0.4, -0.5, 0.9, 'H'], [-0.4, -0.5, -0.8, 'H'],
];
const ETHANOL_BONDS = [[1, 2], [2, 3], [3, 4], [3, 5], [3, 6], [4, 7], [4, 8], [4, 9]];
const ethanolSd = (fields: string, dim = '3D') => ['ethanol', `  test              ${dim}`, '', `${String(ETHANOL_ATOMS.length).padStart(3)}${String(ETHANOL_BONDS.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
  ...ETHANOL_ATOMS.map(([x, y, z, s]) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}${(dim === '3D' ? z : 0).toFixed(4).padStart(10)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
  ...ETHANOL_BONDS.map(([a, b]) => `${String(a).padStart(3)}${String(b).padStart(3)}  1  0`), 'M  END', fields, '$$$$', ''].join('\n');
const elementsOf = (record: string) => { const n = Number(record.split('\n')[3].slice(0, 3)); return record.split('\n').slice(4, 4 + n).map((l) => l.slice(31, 34).trim()); };
const elementsOfV3000 = (sd: string) => { const block = sd.split('M  V30 BEGIN ATOM\n')[1].split('M  V30 END ATOM')[0]; return block.trim().split('\n').map((l) => l.split(/\s+/)[3]); };
const bytes = (t: string) => new TextEncoder().encode(t);
const FIELD_SETS: Record<string, string> = {
  'dense, numbered': '> <PARTIAL_CHARGES>\n9\n' + ETHANOL_ATOMS.map((_, i) => `${i + 1} 0.${i + 1}`).join('\n') + '\n\n> <CAS>\n64-17-5\n',
  // PubChem-style: the count is the rows listed, not the atoms, and atoms with no row are skipped
  'sparse, count of rows': '> <PUBCHEM_MMFF94_PARTIAL_CHARGES>\n3\n2 -0.7\n3 0.1\n9 0.04\n',
  'rows out of order': '> <Q>\n9\n' + [9, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `${i} 0.${i}`).join('\n') + '\n',
  'nine lines of text': '> <SYNONYMS>\n' + ['ethanol', 'ethyl alcohol', 'grain alcohol', 'EtOH', 'methylcarbinol', 'hydroxyethane', 'ethyl hydrate', 'drinking alcohol', 'spirits'].join('\n') + '\n',
  'one line of numbers': '> <Q>\n0.9 0.8 0.7 0.6 0.5 0.4 0.3 0.2 0.1\n',
};

describe('command line: SD records with data fields', () => {
  for (const [what, fields] of Object.entries(FIELD_SETS)) {
    it(`writes the record's atoms in the record's order and the fields as read (${what})`, async () => {
      const { readDrawings, sdFile } = await import('../src/cli/ops');
      const { drawings } = await readDrawings('e.sdf', bytes(ethanolSd(fields)));
      const w = await sdFile(drawings);
      expect(elementsOf(w.data as string)).toEqual(ETHANOL_ATOMS.map((a) => a[3]));
      expect((w.data as string).split('M  END\n')[1]).toBe(fields + '\n$$$$\n');
      expect(w.notes).toEqual([]);
    // (the first of these starts the chemistry engine, which takes a few seconds on a busy machine)
    }, 30000);
  }
  it('keeps the numbering of a flat record with explicit hydrogens too', async () => {
    const { readDrawings, sdFile } = await import('../src/cli/ops');
    const { drawings } = await readDrawings('e.sdf', bytes(ethanolSd(FIELD_SETS['dense, numbered'], '2D')));
    expect(elementsOf((await sdFile(drawings)).data as string)).toEqual(ETHANOL_ATOMS.map((a) => a[3]));
  });
  it('draws the record as before for other outputs: no hydrogens gained', async () => {
    const { readDrawings, writeDrawing } = await import('../src/cli/ops');
    const withFields = (await readDrawings('e.sdf', bytes(ethanolSd(FIELD_SETS['dense, numbered'])))).drawings[0];
    const without = (await readDrawings('e.sdf', bytes(ethanolSd('')))).drawings[0];
    expect(withFields.doc.atoms.size).toBe(3);
    for (const fmt of ['svg', 'cdxml', 'mol'] as const) {
      const a = (await writeDrawing(withFields, fmt)).data, b = (await writeDrawing(without, fmt)).data;
      expect(a).toEqual(b);
    }
  });
  it('says so when the drawing changed and the atoms cannot be kept in the record\'s order', async () => {
    const { readDrawings, sdFile } = await import('../src/cli/ops');
    const { drawings } = await readDrawings('e.sdf', bytes(ethanolSd(FIELD_SETS['dense, numbered'])));
    const hydrogen = [...drawings[0].doc.atoms.values()].find((a) => a.z === 1) ?? [...drawings[0].doc.atoms.values()][0];
    drawings[0].doc.begin('Delete'); drawings[0].doc.removeAtom(hydrogen.id); drawings[0].doc.commit();
    const w = await sdFile(drawings);
    expect(w.notes.join(' ')).toMatch(/numbered by atom may no longer match/);
    expect((w.data as string).split('M  END\n')[1]).toBe(FIELD_SETS['dense, numbered'] + '\n$$$$\n');
  });
});

// ---- command line: a record's own atom order kept only while it still is the drawing (coordinators #879) ----
// V3000 enhanced stereo is written in a collection block as "MDLV30/STERACn" for an AND group (BIOVIA, CTfile Formats,
// 2020, "Stereo collections"). The flag and group are set on ethanol's CH2 carbon only to have an edit that changes
// no atom or bond: set_stereo sets an atom that is not a stereocenter anyway, with a note.
describe('command line: an SD record with data fields changed by set_stereo', () => {
  it('writes the stereo group set on a 3-D record, not the record as it was read', async () => {
    const { readDrawings, sdFile } = await import('../src/cli/ops');
    const { setStereo } = await import('../src/cli/figures');
    const { drawings } = await readDrawings('e.sdf', bytes(ethanolSd(FIELD_SETS['dense, numbered'])));
    const done = await setStereo(drawings[0].doc, { flag: 'abs', groups: [{ type: 'and', group: 1, atoms: [2] }] });
    expect(done.join(' ')).toMatch(/&1: atom 2\b/);
    const w = await sdFile(drawings, true);
    expect(w.data as string).toMatch(/MDLV30\/STERAC1/);
    // the record's own atoms, its explicit hydrogens kept, in its order: the per-atom field still points at them
    expect(elementsOfV3000(w.data as string)).toEqual(ETHANOL_ATOMS.map((a) => a[3]));
    // the group is on the drawing's second atom, the record's carbon numbered 3 (its CH2: atoms 1 H, 2 O, 3 C)
    expect(w.data as string).toMatch(/MDLV30\/STERAC1 ATOMS=\(1 3\)/);
    expect((w.data as string).split('M  END\n')[1]).toBe(FIELD_SETS['dense, numbered'] + '\n$$$$\n');
    expect(w.notes).toEqual([]);
  });

  it('writes a chiral flag set alone on a 3-D record, in the record\'s own order', async () => {
    // V3000 COUNTS line: na nb nsg n3d chiral, the last 1 for the chiral flag set (BIOVIA, CTfile Formats, 2020, "Counts line")
    const { readDrawings, sdFile } = await import('../src/cli/ops');
    const { setStereo } = await import('../src/cli/figures');
    const read = async () => (await readDrawings('e.sdf', bytes(ethanolSd(FIELD_SETS['dense, numbered'])))).drawings;
    expect((await sdFile(await read(), true)).data as string).toMatch(/M {2}V30 COUNTS 9 8 0 0 0\b/);
    const drawings = await read();
    await setStereo(drawings[0].doc, { flag: 'abs' });
    const w = await sdFile(drawings, true);
    expect(w.data as string).toMatch(/M {2}V30 COUNTS 9 8 0 0 1\b/);
    expect(elementsOfV3000(w.data as string)).toEqual(ETHANOL_ATOMS.map((a) => a[3]));
    expect(w.notes).toEqual([]);
  });

  it('writes a 3-D record as read when only a shape was added beside it', async () => {
    const { readDrawings, sdFile } = await import('../src/cli/ops');
    const read = async () => (await readDrawings('e.sdf', bytes(ethanolSd(FIELD_SETS['dense, numbered'])))).drawings;
    const before = (await sdFile(await read(), true)).data;
    const drawings = await read();
    const doc = drawings[0].doc;
    doc.edit('Rectangle', () => { doc.addShape({ kind: 'rect', x1: 300, y1: 300, x2: 340, y2: 330 }); });
    const w = await sdFile(drawings, true);
    expect(w.data).toBe(before);
    expect(w.notes).toEqual([]);
  });

  it('writes it on a flat record too, still in the record\'s own order', async () => {
    const { readDrawings, sdFile } = await import('../src/cli/ops');
    const { setStereo } = await import('../src/cli/figures');
    const { drawings } = await readDrawings('e.sdf', bytes(ethanolSd(FIELD_SETS['dense, numbered'], '2D')));
    await setStereo(drawings[0].doc, { groups: [{ type: 'and', group: 1, atoms: [3] }] });
    const w = await sdFile(drawings, true);
    expect(w.data as string).toMatch(/MDLV30\/STERAC1/);
    expect(w.notes).toEqual([]);
  });

  it('still writes an unchanged 3-D record in its own order', async () => {
    const { readDrawings, sdFile } = await import('../src/cli/ops');
    const { drawings } = await readDrawings('e.sdf', bytes(ethanolSd(FIELD_SETS['dense, numbered'])));
    const w = await sdFile(drawings, true);
    expect(w.data as string).not.toMatch(/STERAC/);
    expect(w.notes).toEqual([]);
  });
});

// ---- command line: a 3-D record's kept hydrogens matched to its own atoms (review of coordinators #879) ----
// V2000 atom line: the atom-atom mapping number is the field mmm after the element (BIOVIA, CTfile Formats, 2020, "Atom
// block"); a mapped hydrogen is kept when the others are taken off (RDKit RemoveHs, removeMapped false). "M  ISO" gives an
// atom's mass number, 2 for deuterium (same source, "Properties block"). Ethanol's atoms as in ETHANOL_ATOMS above: 1 H on
// O, 2 O, 3 CH2 carbon, 4 CH3 carbon, 5 and 6 on carbon 3, 7 to 9 on carbon 4.
const ethanolWith = (map: number, iso = '') => ethanolSd(FIELD_SETS['dense, numbered'])
  .split('\n').map((l, i) => (i === 3 + map ? l.slice(0, 60) + '  7' + l.slice(63) : l)).join('\n')
  .replace('M  END', `${iso ? iso + '\n' : ''}M  END`);
describe('command line: the hydrogens a 3-D record keeps in its drawing', () => {
  const placeOf = (d: { numbered?: { doc: Doc; at?: number[] } }, k: number) => [...d.numbered!.doc.atoms.keys()].indexOf(d.numbered!.at![k]) + 1;
  it('matches a mapped hydrogen with its own atom, not the hydrogen before it on the same carbon', async () => {
    const { readDrawings, withNumbering } = await import('../src/cli/ops');
    const drawings = await withNumbering((await readDrawings('e.sdf', bytes(ethanolWith(6)))).drawings);
    // the drawing keeps O, C, C and the mapped hydrogen; the hydrogen is the record's atom 6, not 5
    expect(drawings[0].doc.atoms.size).toBe(4);
    expect([0, 1, 2, 3].map((k) => placeOf(drawings[0], k))).toEqual([2, 3, 4, 6]);
  });

  it('matches a mapped hydrogen on the last carbon, with dropped ones on another carbon before it', async () => {
    const { readDrawings, sdFile, withNumbering } = await import('../src/cli/ops');
    const { setStereo } = await import('../src/cli/figures');
    const drawings = await withNumbering((await readDrawings('e.sdf', bytes(ethanolWith(9)))).drawings);
    expect([0, 1, 2, 3].map((k) => placeOf(drawings[0], k))).toEqual([2, 3, 4, 9]);
    await setStereo(drawings[0].doc, { flag: 'abs' });
    const w = await sdFile(drawings, true);
    expect(w.data as string).toMatch(/M {2}V30 COUNTS 9 8 0 0 1\b/);
    expect(elementsOfV3000(w.data as string)).toEqual(ETHANOL_ATOMS.map((a) => a[3]));
    expect(w.notes).toEqual([]);
  });

  it('matches a deuterium kept after a dropped hydrogen on the same carbon', async () => {
    const { readDrawings, withNumbering } = await import('../src/cli/ops');
    const drawings = await withNumbering((await readDrawings('e.sdf', bytes(ethanolWith(0, 'M  ISO  1   6   2')))).drawings);
    expect([0, 1, 2, 3].map((k) => placeOf(drawings[0], k))).toEqual([2, 3, 4, 6]);
  });

  it('writes the drawing, with the note, when an atom names other atoms by id', async () => {
    // (a multicentre point names its atoms by id, which the record's own copy numbers differently: not carried onto it)
    const { readDrawings, sdFile } = await import('../src/cli/ops');
    const { setStereo } = await import('../src/cli/figures');
    const { drawings } = await readDrawings('e.sdf', bytes(ethanolSd(FIELD_SETS['dense, numbered'])));
    const doc = drawings[0].doc;
    const [o, c1, c2] = [...doc.atoms.keys()];
    doc.edit('Ring', () => { doc.updateAtom(o, { ringOf: [c1, c2] }); });
    await setStereo(doc, { flag: 'abs' });
    const w = await sdFile(drawings, true);
    expect(w.notes.join(' ')).toMatch(/could not be kept in the record's own order/);
  });
});
