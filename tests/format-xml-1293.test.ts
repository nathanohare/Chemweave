// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxToCdxml, cdxmlToCdx } from '../src/io/cdx';
import { readCml, writeCml } from '../src/io/cml';
import { MAX_OBJECT_ID } from '../src/io/xml';

const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
const drawing = (body: string) => `<CDXML><page><fragment id="9">${body}</fragment></page></CDXML>`;

it('reads D and T text as isotopes while keeping an explicit isotope', () => {
  // IUPAC Red Book 2005, IR-3.2, hydrogen isotope symbols D and T.
  const file = drawing('<n id="1" p="0 0"><t><s>D</s></t></n><n id="2" p="20 0"><t><s>T</s></t></n>'
    + '<n id="3" p="40 0" Isotope="3"><t><s>D</s></t></n>');
  const atoms = [...readCdxml(file).doc.atoms.values()];
  expect(atoms.map((a) => [a.z, a.isotope, a.label])).toEqual([[1, 2, null], [1, 3, null], [1, 3, null]]);
});

it('writes the stored group for each occurrence of the same abbreviation', () => {
  const d = new Doc();
  d.bulk(() => {
    // Synthetic stored graphs with deliberately identical display names.
    d.addAtom(0, 0, 6, { label: 'Example', group: 'CO' });
    d.addAtom(60, 0, 6, { label: 'Example', group: 'CN' });
  });
  const file = xml(writeCdxml(d));
  const groups = [...file.querySelectorAll('n > fragment')];
  expect(groups).toHaveLength(2);
  // IUPAC periodic table, oxygen and nitrogen atomic numbers.
  expect(groups.map((g) => g.querySelector('n[Element]')?.getAttribute('Element'))).toEqual(['8', '7']);
});

it('retains the connections of objects added after the maximum CDX id', () => {
  const { doc } = readCdxml(drawing(`<n id="${MAX_OBJECT_ID}" p="0 0"/><n id="1" p="80 0"/>`));
  doc.edit('Draw', () => {
    const a = doc.addAtom(20, 0);
    const b = doc.addAtom(40, 0);
    doc.addBond(MAX_OBJECT_ID, a.id);
    doc.addBond(a.id, b.id);
  });
  const saved = writeCdxml(doc, { cdx: true });
  const back = readCdxml(cdxToCdxml(cdxmlToCdx(saved))).doc;
  expect(back.atoms.size).toBe(4);
  expect(back.bonds.size).toBe(2);
  expect(back.fragmentOf(MAX_OBJECT_ID).size).toBe(3);
  expect(doc.atoms.size).toBe(4);
});

it('renumbers each reference list in a copied abbreviation', () => {
  const inner = '<fragment id="500" ConnectionOrder="501 502"><n id="501" p="0 0" BondOrdering="503"/>'
    + '<n id="502" p="20 0" NodeType="ExternalConnectionPoint"/>'
    + '<b id="503" B="501" E="502" CrossingBonds="503"/></fragment>';
  const d = new Doc();
  d.bulk(() => d.addAtom(0, 0, 6, { label: 'Example', cdxInner: { label: 'Example', type: 'Fragment', xml: inner } }));
  const f = xml(writeCdxml(d)).querySelector('n > fragment')!;
  const ns = [...f.querySelectorAll('n')], b = f.querySelector('b')!;
  expect(f.getAttribute('ConnectionOrder')).toBe(ns.map((n) => n.id).join(' '));
  expect(ns[0].getAttribute('BondOrdering')).toBe(b.id);
  expect(b.getAttribute('CrossingBonds')).toBe(b.id);
  expect(b.getAttribute('B')).toBe(ns[0].id);
  expect(b.getAttribute('E')).toBe(ns[1].id);
});

it('keeps the majority font-size override separate from the table default', () => {
  const d = new Doc();
  d.bulk(() => d.addShape({ kind: 'table', x1: 0, y1: 0, x2: 200, y2: 50,
    table: { cols: [150, 50], rows: [[{ runs: [{ text: 'Longer text', size: 16 }] }, { runs: [{ text: 'A' }] }]],
      size: 10, head: 0, lines: 'grid' } }));
  const back = readCdxml(writeCdxml(d)).doc;
  const t = [...back.shapes.values()].find((s) => s.kind === 'table')!.table!;
  expect(t.size).toBe(10);
  expect(t.rows[0].map((c) => c.runs[0].size ?? t.size)).toEqual([16, 10]);
});

it('walks fragment children a bounded number of times when writing a chain', () => {
  const d = new Doc();
  d.bulk(() => {
    let prev = d.addAtom(0, 0);
    for (let i = 1; i < 160; i++) {
      const a = d.addAtom(i * 20, i % 2 * 10);
      d.addBond(prev.id, a.id);
      prev = a;
    }
  });
  const visits = vi.spyOn(Element.prototype, 'nextElementSibling', 'get');
  try {
    writeCdxml(d);
    expect(visits.mock.calls.length).toBeLessThan(160 * 80);
  } finally { visits.mockRestore(); }
});

const cml = (body: string) => `<cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1">${body}</molecule></cml>`;

it('drops former Chem4Word names and formulas after an enhanced stereo edit', () => {
  const old = cml('<atomArray><atom id="a1" elementType="C" x2="0" y2="0" mrvStereoGroup="abs"/></atomArray>'
    + '<name>Example name</name><formula concise="Example formula"/>');
  const c = readCml(old)!;
  expect(writeCml(c, 'g1', old)).toContain('Example name');
  c.atoms[0].enhStereo = { type: 'and', group: 1 };
  const saved = writeCml(c, 'g1', old);
  expect(saved).toContain('mrvStereoGroup="and1"');
  expect(saved).not.toContain('Example name');
  expect(saved).not.toContain('Example formula');
});

it('reads many spin marks without scanning every bond for each mark', () => {
  // Synthetic repeated aromatic N–C–N fragments with explicit CML singlet marks.
  const atoms = ['<atom id="plain" elementType="C" x2="-1" y2="0"/>'];
  const bonds: string[] = [];
  for (let i = 0; i < 32; i++) {
    atoms.push(...['N', 'C', 'N'].map((s, j) => `<atom id="a${i}_${j}" elementType="${s}" x2="${j}" y2="${i}"${j === 1 ? ' spinMultiplicity="1"' : ''}/>`));
    bonds.push(...[0, 1].map((j) => `<bond atomRefs2="a${i}_${j} a${i}_${j + 1}" order="A"/>`));
  }
  const input = cml(`<atomArray>${atoms.join('')}</atomArray><bondArray>${bonds.join('')}</bondArray>`);
  const iterate = Array.prototype[Symbol.iterator];
  let passes = 0;
  Array.prototype[Symbol.iterator] = function (this: unknown[]) {
    if (this.length === bonds.length && (this[0] as { a1?: number } | undefined)?.a1 !== undefined) passes++;
    return iterate.call(this);
  };
  try {
    const c = readCml(input)!;
    expect(c.atoms.filter((a) => a.radical === 'singlet')).toHaveLength(32);
    expect(passes).toBeLessThan(10);
  } finally { Array.prototype[Symbol.iterator] = iterate; }
});
