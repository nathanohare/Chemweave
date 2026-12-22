// @vitest-environment jsdom
//
// Chemistry file formats, review findings: repeat groups in Ketcher and Marvin files, an Abs flag,
// an aryl label, a "*" atom and a Marvin alias. Every file is built here; textbook chemistry.
//
// Sources: n-hexane C6H14 (PubChem CID 8058); n-propane C3H8 (CID 6334); n-dodecane C12H26
// (CID 8182); n-octane C8H18 (CID 356); longer chains by the alkanes' formula CnH2n+2. Ketcher's MUL (atoms, mul) and SRU (atoms, subscript, connectivity)
// S-groups: the KET schema in EPAM's Ketcher. Marvin's MultipleSgroup (title = the count, atomRefs
// = one unit's atoms) and SruSgroup: ChemAxon's Marvin Documents format, as RDKit's reader has it.
// A multiple group has two bonds to the rest or none: Ketcher throws "Unsupported cross-bonds number"
// (ketcher-core, sgroup.ts) and RDKit "there must be zero or two bonds from the group to atoms not in
// the group" (MarvinDefs.cpp) for any other. The KET schema (ketcher-core, ket/schema.json): MUL's mul
// a whole number 1 to 1000, SRU's subscript ^[a-zA-Z]$ and connectivity HT, HH or EU.

import { describe, it, expect } from 'vitest';
import { chemFormatOf, queryNotes, readScene, sceneToDoc, writeChemDoodleJson, writeCmlFile, writeKetFile, writeMrvFile, writeSdfFile } from '../src/io/chem-formats';
import { repeatGroups } from '../src/chem/polymer';
import { structures } from '../src/cli/ops';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { ACS_1996 } from '../src/style';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';

type P = [string, number, number];
interface Built { atoms: P[]; bonds: [number, number][]; groups: { atoms: number[]; mul?: unknown; n?: string; sup?: string }[] }

const ketOf = (b: Built) => JSON.stringify({ root: { nodes: [{ $ref: 'mol0' }] }, mol0: { type: 'molecule',
  atoms: b.atoms.map(([label, x, y]) => ({ label, location: [x, y, 0] })), bonds: b.bonds.map((atoms) => ({ type: 1, atoms })),
  sgroups: b.groups.map((g) => (g.sup ? { type: 'SUP', atoms: g.atoms, name: g.sup } : g.n !== undefined ? { type: 'SRU', atoms: g.atoms, subscript: g.n, connectivity: 'HT' } : { type: 'MUL', atoms: g.atoms, mul: g.mul })) } });
const mrvOf = (b: Built, more = '') => `<cml><MDocument><MChemicalStruct><molecule molID="m1"><atomArray>${b.atoms.map(([l, x, y], i) => `<atom id="a${i + 1}" elementType="${l}" x2="${x * 1.54}" y2="${y * 1.54}"/>`).join('')}</atomArray><bondArray>${b.bonds.map(([p, q], i) => `<bond id="b${i + 1}" atomRefs2="a${p + 1} a${q + 1}" order="1"/>`).join('')}</bondArray>${b.groups.map((g, i) => `<molecule molID="m${i + 2}" id="sg${i + 1}" role="${g.n !== undefined ? 'SruSgroup' : 'MultipleSgroup'}" atomRefs="${g.atoms.map((k) => `a${k + 1}`).join(' ')}" title="${g.n ?? g.mul}"/>`).join('')}${more}</molecule></MChemicalStruct></MDocument></cml>`;
const FORMATS = [['ket', ketOf], ['mrv', mrvOf]] as const;

function open(fmt: 'ket' | 'mrv' | 'cdjson' | 'cml' | 'sdf', text: string) {
  const scene = readScene(fmt, text)!;
  return { doc: sceneToDoc(scene, ACS_1996, null, { fromFile: true }).doc, notes: queryNotes(scene) };
}
/** A zigzag chain of carbons turned by `deg`. */
const chain = (n: number, deg = 0): P[] => Array.from({ length: n }, (_, i) => {
  const x = i * 0.866, y = i % 2 ? 0.5 : 0, c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
  return ['C', x * c - y * s, x * s + y * c];
});
const line = (n: number): [number, number][] => Array.from({ length: n - 1 }, (_, i) => [i, i + 1]);
const texts = (d: Doc) => repeatGroups(d).map((g) => [g.text, g.inner.length, g.crossing.length]).sort();
const formula = async (d: Doc) => (await structures(d)).map((s) => s.formula).sort().join(' ');
const write = { ket: writeKetFile, mrv: writeMrvFile };

for (const [fmt, make] of FORMATS) {
  describe(`${fmt === 'ket' ? 'Ketcher' : 'Marvin'} repeat groups`, () => {
    it('CH3-[CH2]4-CH3 opens as hexane with its bracket, at any slant, and is hexane when written back', async () => {
      for (const deg of [0, 30, 90, 137, 180, 250]) {
        const { doc, notes } = open(fmt, make({ atoms: chain(3, deg), bonds: line(3), groups: [{ atoms: [1], mul: 4 }] }));
        expect(notes).toEqual([]);
        expect(texts(doc)).toEqual([['4', 1, 2]]);
        expect(await formula(doc)).toBe('C6H14'); // n-hexane, PubChem CID 8058
        for (const to of ['ket', 'mrv'] as const) expect(await formula(open(to, write[to](doc).text).doc)).toBe('C6H14'); // CID 8058
      }
    }, 60000);

    it('a two-atom unit and one inside another keep their counts', async () => {
      // CH3-[CH2-O]2-CH3 is CH3-CH2-O-CH2-O-CH3, (methoxymethoxy)ethane: C4H10O2 by its atoms (an ether
      // named substitutively, IUPAC Blue Book 2013, P-63.2.4.1)
      const o = chain(4); o[2] = ['O', o[2][1], o[2][2]];
      const ether = open(fmt, make({ atoms: o, bonds: line(4), groups: [{ atoms: [1, 2], mul: 2 }] }));
      expect(texts(ether.doc)).toEqual([['2', 2, 2]]);
      expect(await formula(ether.doc)).toBe('C4H10O2');
      // CH3-[CH2-[CH2]4]2-CH3 is n-dodecane, PubChem CID 8182
      const nest = open(fmt, make({ atoms: chain(4), bonds: line(4), groups: [{ atoms: [1, 2], mul: 2 }, { atoms: [2], mul: 4 }] }));
      expect(nest.notes).toEqual([]);
      expect(texts(nest.doc)).toEqual([['2', 2, 2], ['4', 1, 2]]);
      expect(await formula(nest.doc)).toBe('C12H26');
      for (const to of ['ket', 'mrv'] as const) expect(await formula(open(to, write[to](nest.doc).text).doc)).toBe('C12H26'); // CID 8182
    }, 60000);

    it('a repeat unit opens as its bracket labeled n, and goes back to both files as one', () => {
      const { doc, notes } = open(fmt, make({ atoms: chain(4), bonds: line(4), groups: [{ atoms: [1, 2], n: 'n' }] }));
      expect(notes).toEqual([]);
      expect(texts(doc)).toEqual([['n', 2, 2]]);
      for (const to of ['ket', 'mrv'] as const) {
        const again = open(to, write[to](doc).text);
        expect(again.notes).toEqual([]);
        expect([again.doc.atoms.size, again.doc.bonds.size]).toEqual([4, 3]);
        expect(texts(again.doc)).toEqual([['n', 2, 2]]);
      }
    });

    it('a multiple group on one bond, or on three, has no agreed meaning: read as one unit, and said', async () => {
      const one = open(fmt, make({ atoms: [['C', 0, 0], ['Cl', 1, 0]], bonds: [[0, 1]], groups: [{ atoms: [1], mul: 3 }] }));
      // isobutane's CH, its three CH3 outside: C4H10 (PubChem CID 6360), as drawn
      const three = open(fmt, make({ atoms: [['C', 0, 0], ['C', -0.87, -0.5], ['C', 0.87, -0.5], ['C', 0, 1]], bonds: [[0, 1], [0, 2], [0, 3]], groups: [{ atoms: [0], mul: 2 }] }));
      for (const got of [one, three]) {
        expect(texts(got.doc)).toEqual([]);
        expect(got.notes.join(' ')).toMatch(/1 repeat group was read as one unit.*other than two bonds/);
      }
      expect(await formula(three.doc)).toBe('C4H10');
      // (a whole molecule twice, no bond crossing, keeps its count)
      expect(texts(open(fmt, make({ atoms: chain(3), bonds: line(3), groups: [{ atoms: [0, 1, 2], mul: 2 }] })).doc)).toEqual([['2', 3, 0]]);
    }, 60000);

    it('a count too large to draw out is never drawn out, and is kept when written back to a Marvin file', async () => {
      const { doc } = open(fmt, make({ atoms: chain(3), bonds: line(3), groups: [{ atoms: [1], mul: 5000 }] }));
      expect(doc.atoms.size).toBe(3);
      expect(await formula(doc)).toBe('C5002H10006'); // CH3-[CH2]5000-CH3: an alkane, CnH2n+2 with n = 5002
      const w = writeMrvFile(doc);
      expect(w.notes ?? []).toEqual([]);
      const again = open('mrv', w.text);
      expect(again.doc.atoms.size).toBe(3);
      expect(texts(again.doc)).toEqual([['5000', 1, 2]]);
    }, 60000);

    it('says so for a count that is none, atoms the file has not got, and overlapping or doubled groups', () => {
      const b = (groups: Built['groups']) => open(fmt, make({ atoms: chain(5), bonds: line(5), groups }));
      for (const mul of [0, -3, 2.5, 1e25, 'x', '']) {
        const got = b([{ atoms: [2], mul }]);
        expect(texts(got.doc)).toEqual([]);
        expect(got.notes.join(' ')).toMatch(/1 repeat group was read as one unit/);
      }
      expect(b([{ atoms: [], mul: 2 }]).notes).toHaveLength(1);
      expect(b([{ atoms: [2, 99], mul: 2 }]).notes).toHaveLength(1);
      const over = b([{ atoms: [1, 2], mul: 2 }, { atoms: [2, 3], mul: 3 }]);
      expect(texts(over.doc)).toEqual([['2', 2, 2]]);
      expect(over.notes).toHaveLength(1);
      expect(texts(b([{ atoms: [1, 2], mul: 2 }, { atoms: [2, 1], mul: 3 }]).doc)).toEqual([['2', 2, 2]]);
      // atoms all in one place: no bracket can enclose one of them
      const heap = open(fmt, make({ atoms: chain(3).map(() => ['C', 0, 0] as P), bonds: line(3), groups: [{ atoms: [1], mul: 4 }] }));
      expect(texts(heap.doc)).toEqual([]);
      expect(heap.notes).toHaveLength(1);
    });

    it('a file of thousands of repeat groups opens without hanging, the ones past the limit said', () => {
      const n = 3000;
      const got = open(fmt, make({ atoms: chain(n), bonds: line(n), groups: Array.from({ length: n - 2 }, (_, i) => ({ atoms: [i + 1], mul: 1000000 })) }));
      expect(got.doc.atoms.size).toBe(n);
      expect(got.notes.join(' ')).toMatch(/repeat groups were read as one unit each/);
    }, 30000);
  });
}

describe('repeat groups Ketcher\'s schema has no place for', () => {
  type Ket = { mol0: { atoms: unknown[]; sgroups?: { type: string; mul?: number; subscript?: string; connectivity?: string }[] } };
  /** A chain of n atoms, all but its ends one repeat group labeled `label`, as a Ketcher file. */
  const saved = (label: string, n = 3) => {
    const { doc } = open('mrv', mrvOf({ atoms: chain(n), bonds: line(n), groups: [{ atoms: Array.from({ length: n - 2 }, (_, i) => i + 1), n: label }] }));
    expect(texts(doc)).toEqual([[label, n - 2, 2]]);
    const w = writeKetFile(doc);
    return { mol: (JSON.parse(w.text) as Ket).mol0, notes: (w.notes ?? []).join(' ') };
  };
  it('a label of more than one letter is left out and said, one letter kept', () => {
    for (const label of ['n+1', '1.5', '2-4', 'nm']) {
      const { mol, notes } = saved(label);
      expect(mol.sgroups, label).toBeUndefined();
      expect(mol.atoms, label).toHaveLength(3);
      expect(notes, label).toMatch(/1 repeat unit written without its brackets and label/);
    }
    for (const label of ['n', 'x', 'M']) {
      expect(saved(label), label).toMatchObject({ notes: '', mol: { sgroups: [{ type: 'SRU', subscript: label, connectivity: 'HT' }] } });
    }
  });
  it('a count past 1000 is left out and said, one up to it kept', () => {
    // (five atoms 1000 times are past what is drawn out, so the count itself is written)
    expect(saved('1000', 7)).toMatchObject({ notes: '', mol: { sgroups: [{ type: 'MUL', mul: 1000 }] } });
    for (const label of ['1001', '5000', '12345678901234567890']) {
      const { mol, notes } = saved(label, 7);
      expect(mol.sgroups, label).toBeUndefined();
      expect(notes, label).toMatch(/1 numbered repeat group written as one unit.*count up to 1000/);
    }
  });
  it('a count too long to be exact is not written to a Marvin file rounded: it is said', () => {
    const { doc } = open('mrv', mrvOf({ atoms: chain(3), bonds: line(3), groups: [{ atoms: [1], n: '12345678901234567890' }] }));
    const w = writeMrvFile(doc);
    expect(w.text).not.toMatch(/MultipleSgroup/);
    expect(w.notes!.join(' ')).toMatch(/1 numbered repeat group written as one unit/);
  });
});

describe('groups a drawing has none of', () => {
  it('Marvin copolymer and modification groups, and Ketcher\'s COP and MOD, are said; data and query groups are not', () => {
    const ket = (type: string) => { const j = JSON.parse(ketOf({ atoms: chain(4), bonds: line(4), groups: [{ atoms: [1, 2], n: 'n' }] })) as { mol0: { sgroups: { type: string }[] } }; j.mol0.sgroups[0].type = type; return open('ket', JSON.stringify(j)); };
    const mrv = (role: string) => open('mrv', mrvOf({ atoms: chain(4), bonds: line(4), groups: [] }, `<molecule id="sg1" role="${role}" atomRefs="a2 a3" title="co"/>`));
    for (const got of [ket('COP'), ket('MOD'), mrv('CopolymerSgroup'), mrv('ModificationSgroup')]) {
      expect(got.doc.atoms.size).toBe(4);
      expect(got.notes).toEqual([expect.stringMatching(/^1 copolymer, modification or other bracketed group was read as its atoms alone/)]);
    }
    for (const got of [ket('DAT'), ket('queryComponent'), mrv('DataSgroup')]) expect(got.notes).toEqual([]);
  });
});

describe('repeat groups beside abbreviations', () => {
  it('Marvin: an abbreviation listed inside a multiple group is that abbreviation, not an R', async () => {
    // CH3-[CH(Et)]2-CH3: 3,4-dimethylhexane, an alkane, CnH2n+2 with n = 8
    const text = (role: string, title: string) => `<cml><MDocument><MChemicalStruct><molecule molID="m1"><atomArray><atom id="a1" elementType="C" x2="0" y2="0"/><atom id="a2" elementType="C" x2="1.33" y2="0.77"/><atom id="a3" elementType="C" x2="2.67" y2="0"/><atom id="a4" elementType="R" sgroupRef="sg2" x2="1.33" y2="2.31"/></atomArray><bondArray><bond atomRefs2="a1 a2" order="1"/><bond atomRefs2="a2 a3" order="1"/><bond atomRefs2="a2 a4" order="1"/></bondArray><molecule id="sg1" role="${role}" title="${title}" atomRefs="a2 a4"><molecule id="sg2" role="SuperatomSgroup" title="Et"><atomArray><atom id="a5" elementType="C" x2="1.33" y2="2.31" sgroupAttachmentPoint="1"/><atom id="a6" elementType="C" x2="2.67" y2="3.08"/></atomArray><bondArray><bond atomRefs2="a5 a6" order="1"/></bondArray></molecule></molecule></molecule></MChemicalStruct></MDocument></cml>`;
    const got = open('mrv', text('MultipleSgroup', '2'));
    expect(got.notes).toEqual([]);
    expect([...got.doc.atoms.values()].map((a) => a.label).filter(Boolean)).toEqual(['Et']);
    expect(await formula(got.doc)).toBe('C8H18');
    expect([...open('mrv', text('SruSgroup', 'n')).doc.atoms.values()].map((a) => a.label).filter(Boolean)).toEqual(['Et']);
  }, 30000);
  it('a Ketcher abbreviation holding a multiple group stays drawn out, so the count is kept', async () => {
    // propyl drawn once with its middle CH2 twice, labeled Pr on a chlorine: 1-chlorobutane, C4H9Cl (PubChem CID 8005)
    const at = chain(4); at[0] = ['Cl', at[0][1], at[0][2]];
    const { doc } = open('ket', ketOf({ atoms: at, bonds: line(4), groups: [{ atoms: [1, 2, 3], sup: 'Pr' }, { atoms: [2], mul: 2 }] }));
    expect(await formula(doc)).toBe('C4H9Cl');
  }, 30000);
  it('a repeat unit holding an abbreviation is written round its label, in both files', () => {
    // CH3-[CH(OMe)-CH2]n-CH3, a poly(vinyl ether)
    const { doc } = open('ket', ketOf({ atoms: [...chain(4), ['O', 0.866, 1.5], ['C', 1.73, 2]], bonds: [...line(4), [1, 4], [4, 5]], groups: [{ atoms: [4, 5], sup: 'OMe' }, { atoms: [1, 2, 4, 5], n: 'n' }] }));
    expect(doc.atoms.size).toBe(5);
    expect(texts(doc)).toEqual([['n', 3, 2]]);
    for (const to of ['ket', 'mrv'] as const) expect(texts(open(to, write[to](doc).text).doc)).toEqual([['n', 3, 2]]);
  });
  it('Marvin: a group nested in another group\'s molecule, and one naming a contracted abbreviation', () => {
    const text = `<cml><MDocument><MChemicalStruct><molecule molID="m1"><atomArray><atom id="a1" elementType="C" x2="0" y2="0"/><atom id="a2" elementType="C" x2="1.33" y2="0.77"/><atom id="a3" elementType="C" x2="2.67" y2="0"/><atom id="a4" elementType="C" x2="4" y2="0.77"/></atomArray><bondArray><bond atomRefs2="a1 a2" order="1"/><bond atomRefs2="a2 a3" order="1"/><bond atomRefs2="a3 a4" order="1"/></bondArray><molecule id="sg1" role="MultipleSgroup" title="2" atomRefs="a2 a3"><molecule id="sg2" role="MultipleSgroup" title="4" atomRefs="a3"/></molecule></molecule></MChemicalStruct></MDocument></cml>`;
    expect(texts(open('mrv', text).doc)).toEqual([['2', 2, 2], ['4', 1, 2]]);
  });
  it('a reaction with no arrow, laid out afresh, moves the brackets with their molecule', async () => {
    const mol = (id: string) => `<molecule molID="${id}"><atomArray><atom id="${id}a1" elementType="C" x2="0" y2="0"/><atom id="${id}a2" elementType="C" x2="1.33" y2="0.77"/><atom id="${id}a3" elementType="C" x2="2.67" y2="0"/></atomArray><bondArray><bond atomRefs2="${id}a1 ${id}a2" order="1"/><bond atomRefs2="${id}a2 ${id}a3" order="1"/></bondArray><molecule id="${id}s" role="MultipleSgroup" title="4" atomRefs="${id}a2"/></molecule>`;
    const { doc } = open('mrv', `<cml><MDocument><MChemicalStruct><reaction><reactantList>${mol('p')}</reactantList><agentList/><productList>${mol('q')}</productList></reaction></MChemicalStruct></MDocument></cml>`);
    expect(await formula(doc)).toBe('C6H14 C6H14'); // n-hexane, PubChem CID 8058
  }, 30000);
});

/** 1-Phenylethanol's stereocentre as drawn: C with OH wedged, CH3 and a phenyl label. */
function phenylethanol(flag?: 'Absolute' | 'Racemic' | 'Relative'): Doc {
  const d = new Doc();
  d.style = { ...ACS_1996 };
  d.edit('d', () => {
    const c = d.addAtom(100, 100), o = d.addAtom(100, 85.6, 8), m = d.addAtom(87.5, 107.2), p = d.addAtom(112.5, 107.2, 6, { label: 'Ph' });
    d.addBond(c.id, o.id, 1, 'wedge'); d.addBond(c.id, m.id, 1); d.addBond(c.id, p.id, 1);
    if (flag) addChiralFlag(d, [c.id, o.id, m.id, p.id], flag);
  });
  return d;
}

describe('an Abs flag in formats with no chiral flag', () => {
  it('Marvin, Ketcher and CML files say the wedges are absolute, as they say racemic and relative', () => {
    const marks = (fmt: 'ket' | 'mrv' | 'cml', d: Doc) => readScene(fmt, { ket: writeKetFile, mrv: writeMrvFile, cml: writeCmlFile }[fmt](d).text)!.mols.flatMap((m) => m.atoms.map((a) => a.enh?.type)).filter(Boolean);
    for (const f of ['ket', 'mrv', 'cml'] as const) {
      expect(marks(f, phenylethanol('Absolute')), f).toEqual(['abs']);
      expect(marks(f, phenylethanol('Racemic')), f).toEqual(['and']);
      expect(marks(f, phenylethanol('Relative')), f).toEqual(['or']);
      expect(marks(f, phenylethanol()), f).toEqual([]);
    }
  });
  it('a ChemDoodle file, which has no place for it, says the Abs flag was left out', () => {
    expect(writeChemDoodleJson(phenylethanol('Absolute')).notes!.join(' ')).toMatch(/Abs flag left out/);
    expect(writeChemDoodleJson(phenylethanol()).notes!.join(' ')).not.toMatch(/Abs/);
  });
  it('says it beside another structure\'s enhanced stereo group too', () => {
    const d = phenylethanol('Absolute');
    d.edit('second', () => {
      const c = d.addAtom(300, 100, 6, { enhStereo: { type: 'and', group: 1 } }), o = d.addAtom(300, 85.6, 8), m = d.addAtom(287.5, 107.2), p = d.addAtom(312.5, 107.2, 6, { label: 'Ph' });
      d.addBond(c.id, o.id, 1, 'wedge'); d.addBond(c.id, m.id, 1); d.addBond(c.id, p.id, 1);
    });
    const said = writeChemDoodleJson(d).notes!.join(' ');
    expect(said).toMatch(/enhanced stereo groups/);
    expect(said).toMatch(/Abs flag left out/);
  });
});

/** Ar-C(=O)-CH3 and the like: a label on an acetyl. */
function acetyl(label: string, z = 6): Doc {
  const d = new Doc();
  d.edit('d', () => {
    const r = d.addAtom(87.5, 107.2, z, { label }), c = d.addAtom(100, 100), o = d.addAtom(100, 85.6, 8), m = d.addAtom(112.5, 107.2);
    d.addBond(r.id, c.id, 1); d.addBond(c.id, o.id, 2); d.addBond(c.id, m.id, 1);
  });
  return d;
}

describe('labels in ChemDoodle and Marvin files', () => {
  it('an Ar label comes back from ChemDoodle JSON as aryl, not argon, and the save says it', () => {
    const w = writeChemDoodleJson(acetyl('Ar'));
    const back = [...open('cdjson', w.text).doc.atoms.values()].find((a) => a.label);
    expect([back?.label, back?.z]).toEqual(['Ar', 6]);
    expect(w.notes!.join(' ')).toMatch(/label Ar written as text/);
    // another program's argon atom is argon (element 18)
    expect([...open('cdjson', '{"m":[{"a":[{"x":0,"y":0,"l":"Ar"}]}]}').doc.atoms.values()][0].z).toBe(18);
  });
  it('a * atom comes back from a Marvin file as *, and an R as R', () => {
    for (const l of ['*', 'R', 'R1', 'Ar']) {
      expect(readScene('mrv', writeMrvFile(acetyl(l)).text)!.mols[0].atoms.map((a) => a.sym).filter((s) => s !== 'C' && s !== 'O'), l).toEqual([l]);
    }
  });
  it('a Marvin alias on any atom is its label, as in a molfile', () => {
    const at = (more: string, el = 'C') => readScene('mrv', `<cml><MDocument><MChemicalStruct><molecule molID="m1"><atomArray><atom id="a1" elementType="${el}" ${more} x2="0" y2="0"/><atom id="a2" elementType="O" x2="1.54" y2="0"/></atomArray><bondArray><bond atomRefs2="a1 a2" order="1"/></bondArray></molecule></MChemicalStruct></MDocument></cml>`)!.mols[0].atoms[0];
    expect(at('mrvAlias="Ph"')).toMatchObject({ sym: 'Ph', label: true });
    expect(at('mrvAlias="Boc"', 'N')).toMatchObject({ sym: 'Boc', label: true });
    // the element itself, none, and the array form's "0" are no label
    for (const a of ['mrvAlias="C"', 'mrvAlias=""', 'mrvAlias="0"', '']) expect(at(a), a).toMatchObject({ sym: 'C' });
    expect(at('mrvAlias="0"').label).toBeUndefined();
    expect(at('mrvAlias="D"', 'H')).toMatchObject({ sym: 'H', iso: 2 }); // deuterium, mass 2
    // the array form: one alias for each atom
    const arr = readScene('mrv', '<cml><MDocument><MChemicalStruct><molecule molID="m1"><atomArray atomID="a1 a2" elementType="C O" mrvAlias="Ph 0" x2="0 1.54" y2="0 0"/><bondArray><bond atomRefs2="a1 a2" order="1"/></bondArray></molecule></MChemicalStruct></MDocument></cml>')!;
    expect(arr.mols[0].atoms.map((a) => [a.sym, !!a.label])).toEqual([['Ph', true], ['O', false]]);
    // an atom list keeps its elements, not the alias
    expect(at('mrvQueryProps="L,N,O:" mrvAlias="Ph"')).toMatchObject({ sym: 'N', list: true });
    expect(chemFormatOf('x.mrv', '')).toBe('mrv');
  });
  it('a blank Marvin alias is no label, and one that can\'t be read as chemistry is said', () => {
    const got = (alias: string) => open('mrv', `<cml><MDocument><MChemicalStruct><molecule molID="m1"><atomArray><atom id="a1" elementType="C" mrvAlias="${alias}" x2="0" y2="0"/><atom id="a2" elementType="O" x2="1.54" y2="0"/></atomArray><bondArray><bond atomRefs2="a1 a2" order="1"/></bondArray></molecule></MChemicalStruct></MDocument></cml>`);
    for (const a of ['', ' ', '   ', '&#160;']) {
      expect([...got(a).doc.atoms.values()].map((x) => [x.z, x.label ?? null])).toEqual([[6, null], [8, null]]);
      expect(got(a).notes).toEqual([]);
    }
    expect(got('see text').notes).toEqual([expect.stringMatching(/^1 atom with an alias that can't be read as chemistry is shown as that text, so it is not in the formula/)]);
    for (const a of ['Ph', 'R1', 'Ar']) expect(got(a).notes, a).toEqual([]);
  });
  it('a CML file keeps one unit of a count too large and says so; an SD file keeps its brackets and count', () => {
    const { doc } = open('ket', ketOf({ atoms: chain(3), bonds: line(3), groups: [{ atoms: [1], mul: 5000 }] }));
    expect(writeCmlFile(doc).notes!.join(' ')).toMatch(/1 numbered repeat group written as one unit/);
    const sdf = writeSdfFile(doc);
    expect(sdf.notes).toEqual([]);
    expect(texts(open('sdf', sdf.text).doc)).toEqual([['5000', 1, 2]]);
  });
});

describe('files as they were read and saved before repeat groups were kept', () => {
  it('a drawing\'s n+1, 1.5, 2-4 or 2000 puts no group in a Ketcher file its schema refuses', () => {
    for (const label of ['n+1', '1.5', '2-4', '2000']) {
      const d = new Doc();
      d.style = { ...ACS_1996 };
      d.edit('d', () => {
        const ids = [0, 1, 2].map((i) => d.addAtom(100 + 12.5 * i, i % 2 ? 100 : 107.2).id);
        d.addBond(ids[0], ids[1], 1); d.addBond(ids[1], ids[2], 1);
        const [l, r] = bracketsAround({ x1: 106, y1: 92, x2: 119, y2: 108 }, 'square');
        d.addShape(l); d.addShape({ ...r, repeat: label });
      });
      expect(texts(d), label).toEqual([[label, 1, 2]]);
      expect((JSON.parse(writeKetFile(d).text) as { mol0: { atoms: unknown[]; sgroups?: unknown[] } }).mol0, label).toMatchObject({ atoms: { length: 3 } });
      expect(writeKetFile(d).text, label).not.toMatch(/"sgroups"/);
    }
  });
  it('a multiple group on one bond is its drawn unit, and a blank Marvin alias no label', async () => {
    for (const [fmt, make] of FORMATS) {
      const { doc } = open(fmt, make({ atoms: [['C', 0, 0], ['Cl', 1, 0]], bonds: [[0, 1]], groups: [{ atoms: [1], mul: 3 }] }));
      expect(await formula(doc), fmt).toBe('CH3Cl');
    }
    const text = '<cml><MDocument><MChemicalStruct><molecule molID="m1"><atomArray><atom id="a1" elementType="C" mrvAlias=" " x2="0" y2="0"/><atom id="a2" elementType="O" x2="1.54" y2="0"/></atomArray><bondArray><bond atomRefs2="a1 a2" order="1"/></bondArray></molecule></MChemicalStruct></MDocument></cml>';
    expect(await formula(open('mrv', text).doc)).toBe('CH4O'); // methanol, PubChem CID 887
  }, 30000);
});
