// @vitest-environment jsdom
// Coordinators batch #802 (chemistry file formats, 3 of 5): SD, CIF, CDXML and CML items.
// - CML's hydrogenCount (xml-cml.org schema) is the atom's total hydrogens; spinMultiplicity 2 a doublet.
// - CDX SDK, Atom_NumHydrogens: with it missing "the number of hydrogens is assumed to be the minimum
//   value necessary to satisfy the valence requirements", so a bare N on one bond is NH2.
// - CDX SDK, Bond_Order: ChemDraw's orders include 2.5, 3.5, 4.5, 5, 5.5 and 6.
// Values: methylamine CH5N (CH3 3 H, NH2 2 H), water H2O; thorium's symbol Th (IUPAC periodic table).
// Files and structures are made up here in code.
import { describe, expect, it } from 'vitest';
import { readCml, writeCml } from '../src/io/cml';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { adoptSaved } from '../src/io/document-file';
import { elementOf } from '../src/chem/crystal';
import { gridOf, type ReadCell } from '../src/io/cdxml-table';
import { sdLabelAndName } from '../src/ui/compound-library';
import type { Contents } from '../src/model';

const atom = (id: number, z: number, x: number, more: object = {}) => ({ id, x, y: 0, z, label: null, charge: 0, isotope: 0, just: 'auto', ...more });
const bond = (id: number, a1: number, a2: number, more: object = {}) => ({ id, a1, a2, order: 1, display: 'solid', dpos: 'auto', ...more });
const contents = (atoms: object[], bonds: object[]): Contents => ({ atoms, bonds, captions: [], arrows: [], shapes: [] } as unknown as Contents);
const hc = (text: string) => [...text.matchAll(/hydrogenCount="(\d+)"/g)].map((m) => +m[1]);
const cdxml = (body: string) => `<?xml version="1.0" encoding="UTF-8" ?><CDXML BondLength="14.40" LabelSize="10"><page id="9"><fragment id="8">${body}</fragment></page></CDXML>`;

describe('compound library SD import: a title that is the Name (#724)', () => {
  it('a compound with a name and no number comes back with no Compound Number', () => {
    const items: Record<string, string> = { name: 'ethanol' };
    const item = (...keys: string[]) => keys.map((k) => items[k]).find(Boolean) ?? '';
    expect(sdLabelAndName('ethanol', item)).toEqual({ label: '', name: 'ethanol' });
    // (a short title with no Name item is still read as the number, as before)
    expect(sdLabelAndName('12a', () => '')).toEqual({ label: '12a', name: '' });
  });
});

describe('CIF: an element with no radius named by its label alone (#739)', () => {
  it('Th1 is thorium, not carbon', () => {
    expect(elementOf('Th1', null)).toBe('Th');
    expect(elementOf('C12A', null)).toBe('C');
    expect(elementOf('Am2', null)).toBe('Am');
    // (a residue's name in capitals is not an element: THR is not thorium)
    expect(elementOf('THR', null)).toBe('C');
  });
});

describe('CML hydrogenCount (#783, #786)', () => {
  it('an explicit H joined by a hydrogen bond is not counted on the acceptor (#783)', () => {
    // water's O with its two H, and a third H that is only hydrogen-bonded to it
    const c = contents([atom(1, 8, 0), atom(2, 1, 14), atom(3, 1, -14), atom(4, 1, 0, { y: 14 })],
      [bond(5, 1, 2), bond(6, 1, 3), bond(7, 1, 4, { display: 'hydrogen' })]);
    expect(hc(writeCml(c, 'g'))[0]).toBe(2);
  });
  it('a label N read from a file with no NumHydrogens is written with its rule hydrogens, NH2 (#786)', () => {
    const c = contents([atom(1, 6, 0), atom(2, 7, 14, { label: 'N', fileLabel: true, hByRule: true })], [bond(3, 1, 2)]);
    expect(hc(writeCml(c, 'g'))).toEqual([3, 2]);
  });
});

describe('CML: kept Chem4Word names are dropped when only a radical or hydrogens change (#787)', () => {
  it('methane made a methyl radical loses methane\'s formula and name', () => {
    const old = '<?xml version="1.0"?><cml:cml xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"><c4w:customXmlPartGuid>g</c4w:customXmlPartGuid>'
      + '<cml:molecule id="m1"><cml:formula concise="C 1 H 4"/><cml:name>methane</cml:name><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0" hydrogenCount="4"/></cml:atomArray></cml:molecule></cml:cml>';
    const read = readCml(old)!;
    expect(writeCml(read, 'g', old)).toMatch(/methane/);
    const methyl = { ...read, atoms: read.atoms.map((a) => ({ ...a, radical: 'doublet' as const })) };
    expect(writeCml(methyl, 'g', old)).not.toMatch(/methane/);
  });
});

describe('CDXML: an empty label on a carbon told to run left (#784)', () => {
  it('opens rather than failing the whole file', () => {
    const text = cdxml('<n id="1" p="100 100" NodeType="Fragment" LabelDisplay="Left"><t p="97 103.6" LabelJustification="Left" LabelAlignment="Left"><s font="3" size="10" face="96"></s></t></n><n id="2" p="120 100"/><b id="3" B="1" E="2"/>');
    expect(() => readCdxml(text)).not.toThrow();
    const right = text.replace('LabelDisplay="Left"', 'LabelDisplay="Right"');
    expect(() => readCdxml(right)).not.toThrow();
  });
});

describe('CDXML: ChemDraw bond orders 2.5 to 6 (#792)', () => {
  it('are drawn as the nearest order, said on opening, and written back as the file had them', () => {
    const { doc, stats } = readCdxml(cdxml('<n id="1" p="100 100"/><n id="2" p="120 100"/><b id="3" B="1" E="2" Order="2.5"/>'));
    const b = [...doc.bonds.values()][0];
    expect(b.order).toBe(2);
    expect((stats.notes ?? []).join(' ')).toMatch(/2\.5 to 6/);
    expect(writeCdxml(doc)).toMatch(/Order="2\.5"/);
  });
});

describe('CDXML tables: gridOf on a tall table (#793)', () => {
  it('puts 50,000 rows of one column in place quickly', () => {
    const cells: ReadCell[] = Array.from({ length: 50_000 }, (_, i) => ({ x1: 0, y1: i * 10, x2: 40, y2: i * 10 + 10, cell: { runs: [] }, borders: { left: 0, top: 0, bottom: 0, right: 0 } } as unknown as ReadCell));
    const t = performance.now();
    const g = gridOf(cells)!;
    expect(g.rows).toHaveLength(50_000);
    expect(g.rows[49_999][0]).toBe(cells[49_999]);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

describe('CDXML: a turned centered or right-aligned caption (#782)', () => {
  it('comes back at its own place and width, not its turned box\'s', async () => {
    const { Doc } = await import('../src/model');
    const level = (() => { const d = new Doc(); d.bulk(() => d.addCaption({ x: 100, y: 100, runs: [{ text: 'Example caption' }], justify: 'center' })); return [...readCdxml(writeCdxml(d)).doc.captions.values()][0].width!; })();
    for (const justify of ['center', 'right'] as const) for (const rot of [90, 30, 45, 135]) {
      const d = new Doc();
      d.bulk(() => d.addCaption({ x: 100, y: 100, runs: [{ text: 'Example caption' }], justify, rot }));
      const back = [...readCdxml(writeCdxml(d)).doc.captions.values()][0];
      expect(back.x, `${justify} ${rot}`).toBeCloseTo(100, 0);
      expect(back.width!, `${justify} ${rot}`).toBeCloseTo(level, 0);
    }
  });
});

describe('CDXML saved in place: ChemDraw objects pasted since it was opened (#788)', () => {
  it('a pasted bracketed group is written, and the file\'s own one is not written twice', () => {
    const file = cdxml('<n id="1" p="100 100"/><n id="2" p="120 100"/><b id="3" B="1" E="2"/>')
      .replace('</page>', '<bracketedgroup id="20" BracketedObjectIDs="1 2"/></page>');
    const { doc } = readCdxml(file);
    expect(doc.kept).toHaveLength(1);
    const [a1] = [...doc.atoms.keys()];
    doc.edit('Paste', () => doc.addKept([{ xml: '<bracketedgroup id="7" BracketedObjectIDs="5"/>', refs: { 5: `a${a1}` } }]));
    const out = writeCdxml(doc);
    expect(out.match(/<bracketedgroup/g)).toHaveLength(2);
    // (and a paste after that save, the file as saved now being the one in place)
    adoptSaved(doc, out);
    doc.edit('Paste', () => doc.addKept([{ xml: '<bracketedgroup id="8" BracketedObjectIDs="5"/>', refs: { 5: `a${a1}` } }]));
    expect(writeCdxml(doc).match(/<bracketedgroup/g)).toHaveLength(3);
  });
});

describe('CDXML: a ChemDraw table edited here keeps what its cells held that isn\'t read (#789)', () => {
  it('a picture in a cell is still there after the table is changed and saved', () => {
    const page = (x: number, y: number, inner: string) => `<page BoundingBox="${x} ${y} ${x + 50} ${y + 15}">${inner}<border LineWidth="0" Side="left"/></page>`;
    const words = (t: string) => `<t p="4 10"><s font="3" size="10" face="0">${t}</s></t>`;
    const x = `<?xml version="1.0"?><CDXML LineWidth="0.6" CaptionSize="10"><fonttable><font id="3" charset="iso-8859-1" name="Arial"/></fonttable><page>
      <table BoundingBox="100 100 200 115">${page(100, 100, words('entry'))}${page(150, 100, `${words('picture')}<embeddedobject id="77" BoundingBox="155 102 165 112"/>`)}</table></page></CDXML>`;
    const { doc } = readCdxml(x);
    const s = [...doc.shapes.values()].find((v) => v.table)!;
    const table = structuredClone(s.table!);
    table.rows[0][0].runs = [{ text: 'run' }];
    doc.edit('Edit Table', () => doc.updateShape(s.id, { table }));
    expect(writeCdxml(doc)).toMatch(/<embeddedobject id="77"/);
    // (moved with its cell when the table moves)
    doc.edit('Move', () => doc.updateShape(s.id, { x1: s.x1 + 40, x2: s.x2 + 40 }));
    expect(writeCdxml(doc)).toMatch(/<embeddedobject id="77" BoundingBox="195(\.00)? 102(\.00)? 205(\.00)? 112(\.00)?"/);
  });
});

describe('CML: kept Chem4Word names stay on an unchanged molecule (#787)', () => {
  it('benzene with a hydrogenCount on each carbon, and an iron chloride, keep their names when saved unchanged', () => {
    const head = '<?xml version="1.0"?><cml:cml xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"><c4w:customXmlPartGuid>g</c4w:customXmlPartGuid>';
    const ring = Array.from({ length: 6 }, (_, i) => `<cml:atom id="a${i + 1}" elementType="C" x2="${(20 * Math.cos(i * Math.PI / 3)).toFixed(2)}" y2="${(20 * Math.sin(i * Math.PI / 3)).toFixed(2)}" hydrogenCount="1"/>`).join('');
    const bonds = Array.from({ length: 6 }, (_, i) => `<cml:bond id="b${i + 1}" atomRefs2="a${i + 1} a${(i + 1) % 6 + 1}" order="A"/>`).join('');
    const benzene = `${head}<cml:molecule id="m1"><cml:name>benzene</cml:name><cml:atomArray>${ring}</cml:atomArray><cml:bondArray>${bonds}</cml:bondArray></cml:molecule></cml:cml>`;
    expect(writeCml(readCml(benzene)!, 'g', benzene)).toMatch(/benzene/);
    const fe = `${head}<cml:molecule id="m1"><cml:name>iron chloride</cml:name><cml:atomArray><cml:atom id="a1" elementType="Fe" x2="0" y2="0" hydrogenCount="0"/><cml:atom id="a2" elementType="Cl" x2="20" y2="0" hydrogenCount="0"/></cml:atomArray><cml:bondArray><cml:bond id="b1" atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule></cml:cml>`;
    expect(writeCml(readCml(fe)!, 'g', fe)).toMatch(/iron chloride/);
  });
});
