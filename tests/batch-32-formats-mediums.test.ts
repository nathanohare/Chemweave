// @vitest-environment jsdom
// Coordinators batch #1039 (chemistry file formats, medium): CML names, hapto molfiles, kept ChemDraw objects.
// Chemistry: decalin, bicyclo[4.4.0]decane, and bicyclopentyl, 1,1'-bi(cyclopentane), are both C10H18
// with two CH and eight CH2 (IUPAC, Nomenclature of Organic Chemistry, 2013: P-31.1.4 von Baeyer
// names and P-28 ring assemblies). Indenyl is C9H7, the anion of indene C9H8, so (η⁵-indenyl)(η⁵-Cp)Fe
// is C14H12Fe and (η³-indenyl)PdCl C9H7ClPd; azaferrocene, (η⁵-pyrrolyl)(η⁵-Cp)Fe, is C9H9FeN
// (Elschenbroich, Organometallics, 3rd ed., Wiley-VCH 2006, ch. 15). Files and structures are made up here in code.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import * as cml from '../src/io/cml';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { writeMolFile } from '../src/io/chem-formats';
import { bondHapto } from '../src/chem/hapto';
import { formulaFromJson } from '../src/chem/formula';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const formulaOf = (molblock: string) => {
  const m = RDKit.get_mol(molblock);
  try { return m && m.is_valid() ? formulaFromJson(m.get_json()).formula : null; } finally { m?.delete(); }
};
/** The formula the engine's molfile and a saved molfile each read back as. */
const formulas = (d: Doc) => [formulaOf(toMolfile(d, d.atoms.keys()).molblock), formulaOf(writeMolFile(d).text)];
/** Five atoms in a ring's places, `z(i)` the element of each. */
const pentagon = (doc: Doc, dy: number, z: (i: number) => number = () => 6) => {
  const L = doc.style.bondLength;
  return Array.from({ length: 5 }, (_, i) => { const t = (-90 + i * 72) * Math.PI / 180; return doc.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 + dy, z(i)).id; });
};
const circled = (doc: Doc, ring: number[]) => ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % ring.length], 1.5, 'solid', { circle: true }));
/**
 * An indenyl: its five-ring (five[1] and five[2] the fusion carbons C3a and C7a; five[0] is C1, then
 * five[4] C2 and five[3] C3), circled; the benzo ring circled or Kekulé.
 */
function indenyl(doc: Doc, benzoKekule: boolean): number[] {
  const L = doc.style.bondLength;
  const five = pentagon(doc, -30);
  const benzo = [five[1], ...Array.from({ length: 4 }, (_, i) => doc.addAtom(L * (1.6 + 0.4 * i), -30 - L * (i < 2 ? 0.5 : -0.5)).id), five[2]];
  circled(doc, five);
  if (benzoKekule) [2, 1, 2, 1, 2].forEach((o, i) => doc.addBond(benzo[i], benzo[i + 1], o));
  else for (let i = 0; i < 5; i++) doc.addBond(benzo[i], benzo[i + 1], 1.5, 'solid', { circle: true });
  return five;
}

const HEAD = '<?xml version="1.0"?><cml:cml xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"><c4w:customXmlPartGuid>g</c4w:customXmlPartGuid>';
/** Ten carbons at the same places, CH at a1 and a6, joined by the bonds given, named `name`. */
const tenCarbons = (name: string, pairs: [number, number][]) => {
  const atoms = Array.from({ length: 10 }, (_, i) => `<cml:atom id="a${i + 1}" elementType="C" x2="${(i % 5) * 20}" y2="${i < 5 ? 0 : 20}" hydrogenCount="${i === 0 || i === 5 ? 1 : 2}"/>`).join('');
  const bonds = pairs.map(([p, q], i) => `<cml:bond id="b${i + 1}" atomRefs2="a${p} a${q}" order="S"/>`).join('');
  return `${HEAD}<cml:molecule id="m1">${name ? `<cml:name>${name}</cml:name>` : ''}<cml:atomArray>${atoms}</cml:atomArray><cml:bondArray>${bonds}</cml:bondArray></cml:molecule></cml:cml>`;
};
const DECALIN: [number, number][] = [[1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 1], [6, 7], [7, 8], [8, 9], [9, 10], [10, 1]];
const BICYCLOPENTYL: [number, number][] = [[1, 2], [2, 3], [3, 4], [4, 5], [5, 1], [6, 7], [7, 8], [8, 9], [9, 10], [10, 6], [1, 6]];

describe('CML: a kept Chem4Word name stays only on the same ring system', () => {
  it('writes decalin\'s name back on decalin and not on bicyclopentyl drawn in its place', () => {
    const old = tenCarbons('decalin', DECALIN);
    expect(cml.writeCml(cml.readCml(old)!, 'g', old)).toMatch(/decalin/);
    const other = cml.readCml(tenCarbons('', BICYCLOPENTYL))!;
    expect(cml.writeCml(other, 'g', old)).not.toMatch(/decalin/);
  });
});

describe('η-bonded ligands in molfiles: the anion chosen over the whole π-system', () => {
  it('gives η³-indenyl on PdCl, listed C1, C2, C3 or C2, C1, C7a, the formula C9H7ClPd', () => {
    for (const pick of [[0, 4, 3], [4, 0, 1]]) {
      const d = new Doc();
      d.edit('a', () => {
        const pd = d.addAtom(0, 20, 46).id;
        d.addBond(pd, d.addAtom(-30, 20, 17).id, 1);
        const five = indenyl(d, false);
        bondHapto(d, pd, pick.map((k) => five[k]));
      });
      expect(formulas(d)).toEqual(['C9H7ClPd', 'C9H7ClPd']);
    }
  });

  it('gives an indenyl whose five-ring is circled and whose benzo ring is Kekulé C14H12Fe', () => {
    for (const fusionFirst of [false, true]) {
      const d = new Doc();
      d.edit('a', () => {
        const fe = d.addAtom(0, 0, 26).id;
        const five = indenyl(d, true);
        bondHapto(d, fe, fusionFirst ? [...five.slice(1), five[0]] : five);
        const cp = pentagon(d, 30);
        circled(d, cp);
        bondHapto(d, fe, cp);
      });
      expect(formulas(d)).toEqual(['C14H12Fe', 'C14H12Fe']);
    }
  });

  it('gives azaferrocene drawn with a Kekulé pyrrolyl (N single, C=C–C=C) C9H9FeN', () => {
    const d = new Doc();
    d.edit('a', () => {
      const fe = d.addAtom(0, 0, 26).id;
      const ring = pentagon(d, -30, (i) => (i === 0 ? 7 : 6));
      [1, 2, 1, 2, 1].forEach((o, i) => d.addBond(ring[i], ring[(i + 1) % 5], o));
      bondHapto(d, fe, ring);
      const cp = pentagon(d, 30);
      circled(d, cp);
      bondHapto(d, fe, cp);
    });
    expect(formulas(d)).toEqual(['C9H9FeN', 'C9H9FeN']);
  });
});

describe('η-bonded rings the whole-system choice must not break', () => {
  it('gives ferrocene with one ring carbon of each Cp labelled CH the formula C10H10Fe', () => {
    // ferrocene, C10H10Fe (Elschenbroich, ch. 15)
    const d = new Doc();
    d.edit('a', () => {
      const fe = d.addAtom(0, 0, 26).id;
      for (const dy of [-30, 30]) { const r = pentagon(d, dy); circled(d, r); d.updateAtom(r[2], { label: 'CH' }); bondHapto(d, fe, r); }
    });
    expect(formulas(d)).toEqual(['C10H10Fe', 'C10H10Fe']);
  });

  it('gives ferrocene C10H10Fe when the ring carbon taken as the anion is labelled CH or C', () => {
    // ferrocene, C10H10Fe (Elschenbroich, ch. 15): every ring carbon labelled, so the anion is one
    for (const label of ['CH', 'C']) {
      const d = new Doc();
      d.edit('a', () => {
        const fe = d.addAtom(0, 0, 26).id;
        for (const dy of [-30, 30]) { const r = pentagon(d, dy); circled(d, r); for (const a of r) d.updateAtom(a, { label }); bondHapto(d, fe, r); }
      });
      expect(formulas(d)).toEqual(['C10H10Fe', 'C10H10Fe']);
    }
  });

  it('gives an azolyl ring its own hydrogens: triazolyl C2H2N3, tetrazolyl CHN4, imidazolyl and pyrazolyl C3H3N2', () => {
    // 1,2,4-triazole is C2H3N3 (PubChem CID 9257), 1,2,3-triazole C2H3N3 (CID 67516) and 1H-tetrazole
    // CH2N4 (CID 67519); each azolide anion has one hydrogen fewer (C2H2N3⁻, CHN4⁻), so with Cp⁻ on
    // Fe²⁺ the complexes are C7H7FeN3 and C6H6FeN4
    // (imidazole and pyrazole are C3H4N2, PubChem CID 795 and 1048: the azolides C3H3N2⁻, C8H8FeN2 with CpFe)
    const cases: [number[], string][] = [[[0, 1, 3], 'C7H7FeN3'], [[0, 1, 2], 'C7H7FeN3'], [[0, 1, 2, 3], 'C6H6FeN4'], [[0, 2], 'C8H8FeN2'], [[0, 1], 'C8H8FeN2']];
    // (every turn of the ring, so each ring place is listed first and each carbon is tried as the anion)
    for (const [first, formula] of cases) for (let turn = 0; turn < 5; turn++) for (const drawn of ['circled', 'kekule']) {
      const ns = first.map((i) => (i + turn) % 5);
      const d = new Doc();
      d.edit('a', () => {
        const fe = d.addAtom(0, 0, 26).id;
        const ring = pentagon(d, -30, (i) => (ns.includes(i) ? 7 : 6));
        if (drawn === 'circled') circled(d, ring);
        else [2, 1, 2, 1, 1].forEach((o, i) => d.addBond(ring[i], ring[(i + 1) % 5], o));
        bondHapto(d, fe, ring);
        const cp = pentagon(d, 30);
        circled(d, cp);
        bondHapto(d, fe, cp);
      });
      expect([ns.join(','), drawn, ...formulas(d)]).toEqual([ns.join(','), drawn, formula, formula]);
    }
  });

  it('leaves the NH of a pyrrole ring fused to an η⁵ ring drawn with 1½ bonds its hydrogen', () => {
    // cyclopenta[c]pyrrolyl on CpFe: the five-ring carbons Cp⁻ (Elschenbroich, ch. 15), the fused
    // ring with its NH (opposite the fusion bond) and two CH (pyrrole C4H5N, PubChem CID 8027): C7H6N⁻, so C12H11FeN
    const d = new Doc();
    d.edit('a', () => {
      const L = d.style.bondLength;
      const fe = d.addAtom(0, 0, 26).id;
      const five = pentagon(d, -30);
      circled(d, five);
      const far = [d.addAtom(L * 1.7, -30 - L * 0.4).id, d.addAtom(L * 2.0, -30 + L * 0.4, 7).id, d.addAtom(L * 1.2, -30 + L * 0.8).id];
      const ring2 = [five[1], ...far, five[2]];
      for (let i = 0; i < 4; i++) d.addBond(ring2[i], ring2[i + 1], 1.5, 'solid', { circle: true });
      bondHapto(d, fe, five);
      const cp = pentagon(d, 30);
      circled(d, cp);
      bondHapto(d, fe, cp);
    });
    expect(formulas(d)).toEqual(['C12H11FeN', 'C12H11FeN']);
  });

  it('keeps the hydrogens a label shows on an η³-allyl end taken as the anion', () => {
    // allyl ends typed CH, drawn CH=CH–CH on PdCl: each end has the one hydrogen its label shows
    // (the label is a hand-set count, as Check Structure warns), so the file agrees with the formula
    const d = new Doc();
    d.edit('a', () => {
      const pd = d.addAtom(0, 20, 46).id;
      d.addBond(pd, d.addAtom(-30, 20, 17).id, 1);
      const c = [d.addAtom(-20, -10).id, d.addAtom(0, -20).id, d.addAtom(20, -10).id];
      d.addBond(c[0], c[1], 2);
      d.addBond(c[1], c[2], 1);
      d.updateAtom(c[0], { label: 'CH' });
      d.updateAtom(c[2], { label: 'CH' });
      bondHapto(d, pd, c);
    });
    const [engine, file] = formulas(d);
    expect(file).toBe(engine);
  });
});

describe('Chem4Word CML of a hapto complex', () => {
  it('writes ferrocene in its ionic form: Fe²⁺, each Cp⁻ Kekulé with one C⁻ and a hydrogen on every carbon', () => {
    // ferrocene, C10H10Fe, Fe²⁺ between two C5H5⁻ (Elschenbroich, ch. 15)
    const d = new Doc();
    d.edit('a', () => {
      const fe = d.addAtom(0, 0, 26).id;
      for (const dy of [-30, 30]) { const r = pentagon(d, dy); circled(d, r); bondHapto(d, fe, r); }
    });
    const out = cml.writeCml(d.contents(), 'g');
    const atoms = [...out.matchAll(/<cml:atom [^>]*\/>/g)].map((m) => m[0]);
    expect(atoms.filter((a) => /elementType="Fe"/.test(a)).map((a) => /formalCharge="(-?\d+)"/.exec(a)?.[1])).toEqual(['2']);
    const carbons = atoms.filter((a) => /elementType="C"/.test(a));
    expect(carbons).toHaveLength(10);
    expect(carbons.filter((a) => /formalCharge="-1"/.test(a))).toHaveLength(2);
    expect(carbons.every((a) => /hydrogenCount="1"/.test(a))).toBe(true);
    expect(out).not.toMatch(/order="A"/);
    // read back, all ten carbons are there
    const back = cml.readCml(out)!;
    expect(back.atoms.filter((a) => a.z === 6)).toHaveLength(10);
  });
});

describe('CDXML saved in place: ChemDraw objects kept with the drawing after Undo', () => {
  const FILE = '<?xml version="1.0"?><CDXML><page><fragment id="9"><n id="1" p="100 100"/><n id="2" p="120 100"/><b id="3" B="1" E="2"/></fragment></page></CDXML>';
  it('takes a pasted bracketed group out of the file again when the paste is undone after a save', async () => {
    const { readCdxml } = await import('../src/io/cdxml');
    const { writeCdxml } = await import('../src/io/cdxml-write');
    const { adoptSaved } = await import('../src/io/document-file');
    const { doc } = readCdxml(FILE);
    const [a1] = [...doc.atoms.keys()];
    doc.edit('Paste', () => doc.addKept([{ xml: '<bracketedgroup id="7" BracketedObjectIDs="5"/>', refs: { 5: `a${a1}` } }]));
    const saved = writeCdxml(doc);
    expect(saved.match(/<bracketedgroup/g)).toHaveLength(1);
    adoptSaved(doc, saved);
    doc.undo();
    expect(doc.kept).toHaveLength(0);
    expect(writeCdxml(doc)).not.toMatch(/<bracketedgroup/);
  });

  it('writes a kept group left out while its atom was gone once Undo brings the atom back', async () => {
    const { readCdxml } = await import('../src/io/cdxml');
    const { writeCdxml } = await import('../src/io/cdxml-write');
    const { adoptSaved } = await import('../src/io/document-file');
    const { doc } = readCdxml(FILE);
    const [a1] = [...doc.atoms.keys()];
    doc.edit('Paste', () => doc.addKept([{ xml: '<bracketedgroup id="7" BracketedObjectIDs="5"/>', refs: { 5: `a${a1}` } }]));
    doc.edit('Delete', () => doc.removeAtom(a1));
    const saved = writeCdxml(doc);
    expect(saved).not.toMatch(/<bracketedgroup/);
    adoptSaved(doc, saved);
    doc.undo();
    expect(writeCdxml(doc).match(/<bracketedgroup/g)).toHaveLength(1);
  });

  it('writes the file\'s own bracketed group again once Undo brings back the atom whose deletion took it out', async () => {
    const { readCdxml } = await import('../src/io/cdxml');
    const { writeCdxml } = await import('../src/io/cdxml-write');
    const { adoptSaved } = await import('../src/io/document-file');
    const { doc } = readCdxml(FILE.replace('</page>', '<bracketedgroup id="20" BracketedObjectIDs="1" BracketUsage="Unspecified"/></page>'));
    const [a1] = [...doc.atoms.keys()];
    doc.edit('Delete', () => doc.removeAtom(a1));
    const saved = writeCdxml(doc);
    expect(saved).not.toMatch(/<bracketedgroup/);
    adoptSaved(doc, saved);
    doc.undo();
    expect(writeCdxml(doc).match(/<bracketedgroup/g)).toHaveLength(1);
  });
});
