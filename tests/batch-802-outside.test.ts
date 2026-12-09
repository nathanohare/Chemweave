// @vitest-environment jsdom
// Coordinators batch #802: fixes for the outside review of its pull request.
// - Molfile syntax: BIOVIA CTfile Formats (2020); bond stereo 3 is "cis or trans (either)".
// - Expected molecules from their names (IUPAC 2013 recommendations): 1-chloro-2-fluoroethane FCCCl;
//   2-methylbut-2-ene CC=C(C)C, whose double bond has no E or Z (two methyls on one end).
// - CDX SDK, Bond_Order: ChemDraw's orders include 2.5.
// - CML's hydrogenCount (xml-cml.org schema) is the atom's total hydrogens. Ethane, C2H6: CH3 on each
//   carbon; a singlet carbene carbon (CH3-CH:) has one H (IUPAC Gold Book, "carbenes"); methane CH4;
//   dimethylcarbene (CH3)2C: has none on its carbene carbon; ammonia borane H3N-BH3, a dative N-B bond
//   with three H on each end (IUPAC Gold Book, "dative bond").
// Drawings and files are made up here in code; molfiles are read with RDKit (an independent reader).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { adoptSaved } from '../src/io/document-file';
import { readCml, writeCml } from '../src/io/cml';

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const canon = (text: string): string => { const m = RDKit.get_mol(text); try { return m.get_smiles(); } finally { m.delete(); } };
const L = 30;
const cdxml = (body: string, more = '') => `<?xml version="1.0" encoding="UTF-8" ?><CDXML BondLength="14.40" LabelSize="10"><page id="9"><fragment id="8">${body}</fragment>${more}</page></CDXML>`;

describe('CDXML saved in place after Undo and another paste', () => {
  it('the second paste\'s bracketed group is written', () => {
    const { doc } = readCdxml(cdxml('<n id="1" p="100 100"/><n id="2" p="120 100"/><b id="3" B="1" E="2"/>', '<bracketedgroup id="20" BracketedObjectIDs="1 2"/>'));
    // (a paste: an atom of its own and the bracketed group round it)
    const paste = (x: number, el: number) => doc.edit('Paste', () => {
      const a = doc.addAtom(x, 200);
      doc.addKept([{ xml: `<bracketedgroup id="${el}" BracketedObjectIDs="5"/>`, refs: { 5: `a${a.id}` } }]);
    });
    paste(300, 7);
    adoptSaved(doc, writeCdxml(doc));
    doc.undo();
    paste(400, 8);
    expect(doc.kept).toHaveLength(2);
    // (the file's own and this paste's; the undone paste's atom is gone, and its group with it)
    expect(writeCdxml(doc).match(/<bracketedgroup/g)).toHaveLength(2);
  });
});

describe('CDXML: a bond of order 2.5 made triple, then double', () => {
  it('is saved as a double bond', () => {
    const { doc } = readCdxml(cdxml('<n id="1" p="100 100"/><n id="2" p="120 100"/><b id="3" B="1" E="2" Order="2.5"/>'));
    const [b] = [...doc.bonds.values()];
    expect(b.order).toBe(2);
    doc.edit('Triple', () => doc.updateBond(b.id, { order: 3 }));
    doc.edit('Double', () => doc.updateBond(b.id, { order: 2 }));
    const out = writeCdxml(doc);
    expect(out).not.toMatch(/Order="2\.5"/);
    expect(out).toMatch(/<b [^>]*Order="2"/);
  });
});

describe('CDXML: a table whose cells the file lists out of order', () => {
  it('keeps each picture in its own cell when the table is edited', () => {
    const page = (x: number, y: number, inner: string) => `<page BoundingBox="${x} ${y} ${x + 50} ${y + 15}">${inner}<border LineWidth="0" Side="left"/></page>`;
    const words = (t: string) => `<t p="4 10"><s font="3" size="10" face="0">${t}</s></t>`;
    // (the right-hand cell, with the picture, listed first)
    const x = `<?xml version="1.0"?><CDXML LineWidth="0.6" CaptionSize="10"><fonttable><font id="3" charset="iso-8859-1" name="Arial"/></fonttable><page>
      <table BoundingBox="100 100 200 115">${page(150, 100, `${words('picture')}<embeddedobject id="77" BoundingBox="155 102 165 112"/>`)}${page(100, 100, words('entry'))}</table></page></CDXML>`;
    const { doc } = readCdxml(x);
    const s = [...doc.shapes.values()].find((v) => v.table)!;
    const table = structuredClone(s.table!);
    table.rows[0][0].runs = [{ text: 'run' }];
    doc.edit('Edit Table', () => doc.updateShape(s.id, { table }));
    const out = new DOMParser().parseFromString(writeCdxml(doc), 'application/xml');
    const cell = out.getElementsByTagName('embeddedobject')[0]?.parentElement;
    expect(cell?.getAttribute('BoundingBox')?.split(/\s+/).map(Number)[0]).toBeCloseTo(150);
  });
  it('also where the cells give only BoundsInParent, as the reader reads them', () => {
    const page = (x: number, y: number, inner: string) => `<page BoundsInParent="${x} ${y} ${x + 50} ${y + 15}">${inner}<border LineWidth="0" Side="left"/></page>`;
    const words = (t: string) => `<t p="4 10"><s font="3" size="10" face="0">${t}</s></t>`;
    const x = `<?xml version="1.0"?><CDXML LineWidth="0.6" CaptionSize="10"><fonttable><font id="3" charset="iso-8859-1" name="Arial"/></fonttable><page>
      <table BoundingBox="100 100 200 115">${page(150, 100, `${words('picture')}<embeddedobject id="77" BoundingBox="155 102 165 112"/>`)}${page(100, 100, words('entry'))}</table></page></CDXML>`;
    const { doc } = readCdxml(x);
    const s = [...doc.shapes.values()].find((v) => v.table)!;
    const table = structuredClone(s.table!);
    table.rows[0][0].runs = [{ text: 'run' }];
    doc.edit('Edit Table', () => doc.updateShape(s.id, { table }));
    const out = new DOMParser().parseFromString(writeCdxml(doc), 'application/xml');
    const box = out.getElementsByTagName('embeddedobject')[0]?.parentElement;
    const at = (box?.getAttribute('BoundingBox') ?? box?.getAttribute('BoundsInParent'))?.split(/\s+/).map(Number)[0];
    expect(at).toBeCloseTo(150);
    // (and not moved: the cell is where it was)
    expect(out.getElementsByTagName('embeddedobject')[0].getAttribute('BoundingBox')).toMatch(/^155(\.00)? 102/);
  });
});

describe('molfile: a label with its group kept from the file, bonded at two atoms', () => {
  it('F-CH2CH2-Cl with the group CC: the Cl goes to the carbon its bond meets', () => {
    const d = new Doc();
    d.bulk(() => {
      const f = d.addAtom(0, 0, 9), c = d.addAtom(L, 0, 6), cl = d.addAtom(2 * L, 0, 17);
      d.updateAtom(c.id, { label: 'CH2CH2', group: 'CC' });
      d.addBond(f.id, c.id);
      d.addBond(c.id, cl.id, 1, 'solid', { beginAttach: 3 });
    });
    expect(canon(toMolfile(d, new Set(d.atoms.keys()), '', { files: true }).molblock)).toBe(canon('FCCCl'));
  });
  it('F-CH2SiH2-Cl with the group C[SiH2]: the silicon keeps both its hydrogens', () => {
    const d = new Doc();
    d.bulk(() => {
      const f = d.addAtom(0, 0, 9), c = d.addAtom(L, 0, 6), cl = d.addAtom(2 * L, 0, 17);
      d.updateAtom(c.id, { label: 'CH2SiH2', group: 'C[SiH2]' });
      d.addBond(f.id, c.id);
      // (character 3 is the Si)
      d.addBond(c.id, cl.id, 1, 'solid', { beginAttach: 3 });
    });
    for (const files of [false, true]) expect(canon(toMolfile(d, new Set(d.atoms.keys()), '', { files }).molblock)).toBe(canon('FC[SiH2]Cl'));
  });
});

describe('molfile: a double bond inside a label with two of the same group on one end', () => {
  it('CH=CMe2 written as CH=C(CH3)2 on a carbon is a plain double bond, not "either"', () => {
    const d = new Doc();
    d.bulk(() => { const a = d.addAtom(0, 0, 6), b = d.addAtom(L, 0, 6); d.updateAtom(b.id, { label: 'CH=C(CH3)2' }); d.addBond(a.id, b.id); });
    const mb = toMolfile(d, new Set(d.atoms.keys())).molblock;
    expect(canon(mb)).toBe(canon('CC=C(C)C'));
    expect(mb).not.toMatch(/^ +\d+ +\d+ +2 +3$/m);
    // (CH=CHCH3 still is: its ends differ)
    const e = new Doc();
    e.bulk(() => { const a = e.addAtom(0, 0, 6), b = e.addAtom(L, 0, 6); e.updateAtom(b.id, { label: 'CH=CHCH3' }); e.addBond(a.id, b.id); });
    expect(toMolfile(e, new Set(e.atoms.keys())).molblock).toMatch(/^ +\d+ +\d+ +2 +3$/m);
  });
  it('CH=C(R1)R2, two different R groups, is still "either"', () => {
    const d = new Doc();
    d.bulk(() => { const a = d.addAtom(0, 0, 6), b = d.addAtom(L, 0, 6); d.updateAtom(b.id, { label: 'CH=C(R1)R2' }); d.addBond(a.id, b.id); });
    expect(toMolfile(d, new Set(d.atoms.keys())).molblock).toMatch(/^ +\d+ +\d+ +2 +3$/m);
  });
});

describe('CML: a Chem4Word file that leaves out one atom\'s hydrogenCount', () => {
  it('drops the old name when only the hydrogens of an atom it gave a count for change', () => {
    const old = '<?xml version="1.0"?><cml:cml xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"><c4w:customXmlPartGuid>g</c4w:customXmlPartGuid>'
      + '<cml:molecule id="m1"><cml:formula concise="C 2 H 6"/><cml:name>ethane</cml:name><cml:atomArray>'
      + '<cml:atom id="a1" elementType="C" x2="0" y2="0" hydrogenCount="3"/><cml:atom id="a2" elementType="C" x2="20" y2="0"/>'
      + '</cml:atomArray><cml:bondArray><cml:bond id="b1" atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule></cml:cml>';
    const read = readCml(old)!;
    // (unchanged: it keeps its name, matched without the missing count)
    expect(writeCml(read, 'g', old)).toMatch(/ethane/);
    // (the carbon the file counted made a singlet carbene, one H: no longer ethane)
    const [first] = read.atoms;
    const carbene = { ...read, atoms: read.atoms.map((a) => (a.id === first.id ? { ...a, radical: 'singlet' as const } : a)) };
    expect(writeCml(carbene, 'g', old)).not.toMatch(/ethane/);
  });
});

describe('CML: a Chem4Word file that leaves out a count on a carbon with a hydrogen drawn as an atom', () => {
  it('keeps its name when saved unchanged', () => {
    // (methane with one of its four hydrogens drawn: CH4 all the same)
    const old = '<?xml version="1.0"?><cml:cml xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"><c4w:customXmlPartGuid>g</c4w:customXmlPartGuid>'
      + '<cml:molecule id="m1"><cml:name>methane</cml:name><cml:atomArray>'
      + '<cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="H" x2="20" y2="0"/>'
      + '</cml:atomArray><cml:bondArray><cml:bond id="b1" atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule></cml:cml>';
    expect(writeCml(readCml(old)!, 'g', old)).toMatch(/methane/);
  });
});

describe('CML: unchanged Chem4Word structures whose file leaves the counts out keep their names', () => {
  const head = '<?xml version="1.0"?><cml:cml xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"><c4w:customXmlPartGuid>g</c4w:customXmlPartGuid>';
  it('a singlet carbene, as Chem4Word saves one (spinMultiplicity 1, no count)', () => {
    const old = `${head}<cml:molecule id="m1"><cml:name>dimethylcarbene</cml:name><cml:atomArray>`
      + '<cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="C" x2="20" y2="0" spinMultiplicity="1"/><cml:atom id="a3" elementType="C" x2="40" y2="0"/>'
      + '</cml:atomArray><cml:bondArray><cml:bond id="b1" atomRefs2="a1 a2" order="S"/><cml:bond id="b2" atomRefs2="a2 a3" order="S"/></cml:bondArray></cml:molecule></cml:cml>';
    expect(writeCml(readCml(old)!, 'g', old)).toMatch(/dimethylcarbene/);
  });
  it('a dative bond, which the valence doesn\'t count', () => {
    const old = `${head}<cml:molecule id="m1"><cml:name>ammonia borane</cml:name><cml:atomArray>`
      + '<cml:atom id="a1" elementType="N" x2="0" y2="0"/><cml:atom id="a2" elementType="B" x2="20" y2="0"/>'
      + '</cml:atomArray><cml:bondArray><cml:bond id="b1" atomRefs2="a1 a2" order="S" c4w:display="dative"/></cml:bondArray></cml:molecule></cml:cml>';
    expect(writeCml(readCml(old)!, 'g', old)).toMatch(/ammonia borane/);
  });
});

describe('CML: Chem4Word names matched by place in a file drawn at another scale', () => {
  const head = '<?xml version="1.0"?><cml:cml xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"><c4w:customXmlPartGuid>g</c4w:customXmlPartGuid>';
  const ethane = (id: string, name: string, x: number, L: number) => `<cml:molecule id="${id}"><cml:name>${name}</cml:name><cml:atomArray>`
    + `<cml:atom id="${id}a1" elementType="C" x2="${x}" y2="0" hydrogenCount="3"/><cml:atom id="${id}a2" elementType="C" x2="${x + L}" y2="0" hydrogenCount="3"/>`
    + `</cml:atomArray><cml:bondArray><cml:bond id="${id}b1" atomRefs2="${id}a1 ${id}a2" order="S"/></cml:bondArray></cml:molecule>`;
  for (const L of [10, 40]) {
    it(`two identical molecules keep their own names, unchanged, at bond length ${L}`, () => {
      // (away from the origin, so a middle measured at the wrong scale lands nearer the other copy)
      const old = `${head}${ethane('m1', 'ONE', 10 * L, L)}${ethane('m2', 'TWO', 11.5 * L, L)}</cml:cml>`;
      const out = writeCml(readCml(old)!, 'g', old);
      expect(out.indexOf('ONE')).toBeGreaterThan(-1);
      expect(out.indexOf('ONE')).toBeLessThan(out.indexOf('TWO'));
      // (each name with the molecule at its own place: ONE on the left one)
      const first = out.slice(0, out.indexOf('</cml:molecule>'));
      const xs = [...first.matchAll(/x2="([-\d.]+)"/g)].map((m) => Number(m[1]));
      const second = out.slice(out.indexOf('</cml:molecule>'));
      const xs2 = [...second.matchAll(/x2="([-\d.]+)"/g)].map((m) => Number(m[1]));
      expect(Math.max(...xs)).toBeLessThan(Math.min(...xs2));
    });
  }
});

describe('CML: a singlet carbene from a file that leaves the counts out, made an ordinary carbon', () => {
  it('loses its name', () => {
    const old = '<?xml version="1.0"?><cml:cml xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"><c4w:customXmlPartGuid>g</c4w:customXmlPartGuid>'
      + '<cml:molecule id="m1"><cml:name>dimethylcarbene</cml:name><cml:atomArray>'
      + '<cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="C" x2="20" y2="0" spinMultiplicity="1" radical="divalent1"/><cml:atom id="a3" elementType="C" x2="40" y2="0"/>'
      + '</cml:atomArray><cml:bondArray><cml:bond id="b1" atomRefs2="a1 a2" order="S"/><cml:bond id="b2" atomRefs2="a2 a3" order="S"/></cml:bondArray></cml:molecule></cml:cml>';
    const read = readCml(old)!;
    expect(read.atoms.some((a) => a.radical === 'singlet')).toBe(true);
    expect(writeCml(read, 'g', old)).toMatch(/dimethylcarbene/);
    const plain = { ...read, atoms: read.atoms.map((a) => ({ ...a, radical: undefined })) };
    expect(writeCml(plain, 'g', old)).not.toMatch(/dimethylcarbene/);
  });
});
