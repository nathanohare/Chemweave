// @vitest-environment jsdom
//
// Isomers a SMILES and a standard InChIKey leave out (cis and trans at a square planar metal, fac and mer, the enantiomers of an
// allene or a hindered biaryl) are different compounds in the spreadsheet's DUPLICATE and in the Compound Library, while one
// compound drawn two ways stays one. Every drawing is made here. That the pairs are different compounds is from the IUPAC
// recommendations: cis and trans, fac and mer from the Red Book 2005, IR-9.3.3.3 and IR-9.3.3.4; allenes and biaryls from the
// 2013 recommendations, P-93.4.2.2.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Atom, type Bond, type Contents } from '../src/model';
import { ACS_1996 } from '../src/style';
import { structureDoc, structureMolfile } from '../src/sheet/structure-doc';
import { molProps } from '../src/chem/props';
import { drawnOutMolfile } from '../src/chem/molfile';
import { sameMolecule } from '../src/io/same-molecule';
import { Workbook } from '../src/sheet/workbook';
import { SheetChem } from '../src/sheet/sheet-chem';
import type { MolProps } from '../src/sheet/properties';
import { addStructures, type StructureIn } from '../src/ui/compound-library';
import { emptyLibrary, noteMentions, sameIsomer, type LibCompound, type LibraryData } from '../src/library/library';
import * as structures from '../src/library/structures';
import { measuredReports } from '../src/library/saved-reports';
import { smilesMolblock } from '../src/chem/smiles-molfile';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

type P = [number, number];
type At = [x: number, y: number, z?: number, rest?: Partial<Atom>];
type Join = [from: number, to: number, order?: number, display?: Bond['display']];
const drawn = (atoms: At[], joins: Join[]): Contents => {
  const d = new Doc();
  d.begin('Draw');
  const ids = atoms.map(([x, y, z = 6, rest = {}]) => { const a = d.addAtom(x, y); d.updateAtom(a.id, { z, ...rest }); return a.id; });
  for (const [i, j, order = 1, display = 'solid'] of joins) d.addBond(ids[i], ids[j], order, display);
  d.commit();
  return JSON.parse(JSON.stringify({ atoms: [...d.atoms.values()], bonds: [...d.bonds.values()], captions: [], arrows: [], shapes: [] })) as Contents;
};
const molfile = (c: Contents): string => { const m = structureMolfile(c, ACS_1996).molblock; expect(m).toBeTruthy(); return m!; };
const props = (input: string): MolProps => { const r = molProps(RDKit, input); if ('error' in r) throw new Error(r.error); return r as MolProps; };

const FLIPPED: Partial<Record<Bond['display'], Bond['display']>> = { wedge: 'hashWedge', hashWedge: 'wedge', bold: 'hash', hash: 'bold' };
const X: P[] = [[-14, -14], [14, -14], [14, 14], [-14, 14]], CROSS: P[] = [[0, -20], [20, 0], [0, 20], [-20, 0]];
/** A metal with ligands of one atom each at these places; an ammine's nitrogen by a plain or a dative bond. */
const metal = (z: number, ligands: number[], at: P[] = X, ammine: Bond['display'] = 'solid') =>
  drawn([[0, 0, z], ...ligands.map((l, i): At => [...at[i], l])], ligands.map((l, i): Join => (l === 7 ? [i + 1, 0, 1, ammine] : [0, i + 1])));
const cisplatin = (at?: P[], ammine?: Bond['display']) => metal(78, [7, 7, 17, 17], at, ammine), transplatin = (at?: P[], ammine?: Bond['display']) => metal(78, [7, 17, 7, 17], at, ammine);
const HEX: P[] = [[0, -20], [17, -10], [17, 10], [0, 20], [-17, 10], [-17, -10]];
/** An octahedron drawn the usual way: two ligands in the page, two towards the reader and two away. */
const octahedron = (z: number, ligands: number[]) => drawn([[0, 0, z], ...ligands.map((l, i): At => [...HEX[i], l])], ligands.map((_, i): Join => [0, i + 1, 1, i === 2 || i === 4 ? 'wedge' : i === 1 || i === 5 ? 'hashWedge' : 'solid']));
/** 2,3-Pentadiene, one methyl group's bond towards the reader or away. */
const allene = (d: Bond['display']) => drawn([[0, 0], [17, 10], [37, 10], [57, 10], [74, 0]], [[0, 1], [1, 2, 2], [2, 3, 2], [3, 4, 1, d]]);
const six = (x: number, y: number, first = 0): P[] => Array.from({ length: 6 }, (_, i) => { const t = first + (i * Math.PI) / 3; return [x + 20 * Math.cos(t), y + 20 * Math.sin(t)]; });
const benzene = (from: number, kekule = 0): Join[] => Array.from({ length: 6 }, (_, i): Join => [from + i, from + ((i + 1) % 6), (i + kekule) % 2 ? 2 : 1]);
/** 2-Chloro-2'-fluoro-6-methylbiphenyl, the chlorine towards the reader or away. */
const biaryl = (d: Bond['display'], kekule = 0, extra: { atoms?: At[]; joins?: Join[] } = {}) => {
  const [a, b] = [six(0, 0), six(60, 0, Math.PI)];
  return drawn([...[...a, ...b].map(([x, y]): At => [x, y]), [a[1][0] * 2, a[1][1] * 2, 17], [a[5][0] * 2, a[5][1] * 2], [60 + (b[1][0] - 60) * 2, b[1][1] * 2, 9], ...(extra.atoms ?? [])],
    [...benzene(0, kekule), ...benzene(6, kekule), [0, 6], [1, 12, 1, d], [5, 13], [7, 14], ...(extra.joins ?? [])]);
};
/** The same drawing turned by an angle, its mirror image seen from behind where asked. */
const moved = (c: Contents, turn: number, behind = false): Contents => ({
  ...c,
  atoms: c.atoms.map((a) => { const y = behind ? -a.y : a.y; return { ...a, x: 7 + a.x * Math.cos(turn) - y * Math.sin(turn), y: 3 + a.x * Math.sin(turn) + y * Math.cos(turn) }; }).reverse(),
  bonds: c.bonds.map((b) => ({ ...b, display: behind ? FLIPPED[b.display] ?? b.display : b.display })),
});

const stool = (legs: number[]) => drawn([[0, 0, 77], [0, -20, 6, { label: 'Cp*' }], ...legs.map((z, i): At => [...([[20, 0], [0, 20], [-20, 0]] as P[])[i], z])], [[0, 1], [0, 2], [0, 3], [0, 4]]);
/** 1,3-Bis(2-chloro-6-methylphenyl)benzene, its mirror line upright, with the wedge of each chlorine. */
const terphenyl = (left: Bond['display'], right: Bond['display']) => {
  const mid = six(0, 0, Math.PI / 6), [l, r] = [six(-52, 30, -Math.PI / 6), six(52, 30, Math.PI + Math.PI / 6)];
  const out = (x: number, y: number, p: P): P => [x + (p[0] - x) * 2, y + (p[1] - y) * 2];
  return drawn([...mid, ...l, ...r].map(([x, y]): At => [x, y]).concat([[...out(-52, 30, l[1]), 17], [...out(-52, 30, l[5]), 6], [...out(52, 30, r[5]), 17], [...out(52, 30, r[1]), 6]]),
    [...benzene(0), ...benzene(6), ...benzene(12), [2, 6], [0, 12], [7, 18, 1, left], [11, 19], [17, 20, 1, right], [13, 21]]);
};

/** Pt(0) with two phosphorus ligands and two imidazolidin-2-ylidenes, each next to the other or opposite it. */
const carbenes = (across: boolean) => {
  const at: P[] = [[0, -20], [20, 0], [0, 20], [-20, 0]], c = across ? [0, 2] : [0, 1], p = [0, 1, 2, 3].filter((i) => !c.includes(i));
  const ring = ([x, y]: P): At[] => [[x, y], ...([[1.6, 0.6], [2.4, 0.4], [2.4, -0.4], [1.6, -0.6]] as P[]).map(([u, v], i): At => [x * u - y * v, y * u + x * v, i === 0 || i === 3 ? 7 : 6])];
  return drawn([[0, 0, 78], ...p.map((i): At => [...at[i], 15]), ...ring(at[c[0]]), ...ring(at[c[1]])],
    [[0, 1], [0, 2], ...[3, 8].flatMap((k): Join[] => [[0, k], [k, k + 1], [k + 1, k + 2], [k + 2, k + 3], [k + 3, k + 4], [k + 4, k]])]);
};

const pairs: [string, () => [Contents, Contents]][] = [
  ['cisplatin and transplatin', () => [cisplatin(), transplatin()]],
  ['cisplatin and transplatin with dative bonds', () => [cisplatin(X, 'dative'), transplatin(X, 'dative')]],
  ['fac and mer triamminetrichlorocobalt', () => [octahedron(27, [7, 7, 7, 17, 17, 17]), octahedron(27, [7, 7, 17, 7, 17, 17])]],
  ['the enantiomers of 2,3-pentadiene', () => [allene('wedge'), allene('hashWedge')]],
  ['the enantiomers of a hindered biaryl', () => [biaryl('wedge'), biaryl('hashWedge')]],
];
const ones: [string, () => [Contents, Contents]][] = [
  ['cisplatin with its ligands on a cross and on an X', () => [cisplatin(), cisplatin(CROSS)]],
  ['cisplatin with dative bonds, on a cross and on an X', () => [cisplatin(X, 'dative'), cisplatin(CROSS, 'dative')]],
  ['transplatin turned', () => [transplatin(), moved(transplatin(), 0.7)]],
  ['2,3-pentadiene seen from behind', () => [allene('wedge'), moved(allene('wedge'), 0.4, true)]],
  ['2,3-pentadiene drawn flat, which may be either enantiomer', () => [allene('solid'), allene('wedge')]],
  ['a biaryl in its other Kekulé form', () => [biaryl('wedge'), moved(biaryl('wedge', 1), 1.1)]],
  // tetrahedral, so its places on a cross mean nothing (d10 zinc(II): Miessler, Fischer and Tarr, Inorganic Chemistry, §9.3.2)
  ['tetrahedral diamminedichlorozinc with its ligands in another order', () => [metal(30, [7, 7, 17, 17]), metal(30, [7, 17, 7, 17])]],
  // the three legs of a piano stool are all next to each other, so it has one form with two like ones (IUPAC Red Book 2005, IR-10.2.5)
  ['a Cp* iridium complex with its legs in another order', () => [stool([17, 17, 15]), stool([17, 15, 17])]],
  // platinum(0) with four ligands is a tetrahedron, as Pt(PPh3)4 is (d10: Miessler, Fischer and Tarr, Inorganic Chemistry, §9.3.2)
  ['a tetrahedral platinum(0) complex with its ligands in another order', () => [metal(78, [15, 15, 33, 33]), metal(78, [15, 33, 15, 33])]],
  // platinum(0) with two N-heterocyclic carbenes, which give a pair each and so leave it d10 (Miessler, Fischer and Tarr, Inorganic Chemistry, §13.6.2)
  ['a tetrahedral platinum(0) complex of two carbenes drawn with single bonds', () => [carbenes(false), carbenes(true)]],
  ['a terphenyl with two like axes, one of them shown in each drawing', () => [terphenyl('wedge', 'solid'), terphenyl('solid', 'wedge')]],
];

/** The rows DUPLICATE names for two structures and, where given, a SMILES typed in the third row. */
const duplicates = async (a: Contents, b: Contents, typed?: string): Promise<unknown[]> => {
  const wb = new Workbook();
  const chem = new SheetChem({ ready: true, props: async (mols: string[]) => mols.map((m) => molProps(RDKit, m)), substructure: async () => ({ results: [] }) } as unknown as ConstructorParameters<typeof SheetChem>[0], (c) => structureMolfile(c, ACS_1996));
  chem.onAnswers = () => wb.recalc();
  wb.chem = chem;
  const sh = wb.sheet;
  wb.edit('Enter', () => {
    sh.setStructure(0, 0, a);
    sh.setStructure(1, 0, b);
    if (typed) sh.setInput(2, 0, typed);
    for (let r = 0; r < 3; r++) sh.setInput(r, 1, `=DUPLICATE(A${r + 1},A1:A3)`);
  });
  sh.value(0, 1);
  for (let i = 0; i < 4 && chem.busy; i++) await chem.settled();
  return [0, 1, ...(typed ? [2] : [])].map((r) => sh.value(r, 1));
};

describe('DUPLICATE tells apart isomers whose InChIKeys are the same', () => {
  it.each(pairs)('%s', async (_name, two) => {
    const [a, b] = two(), [p, q] = [props(molfile(a)), props(molfile(b))];
    expect([p.smiles, p.inchikey]).toEqual([q.smiles, q.inchikey]);
    expect(await duplicates(a, b)).toEqual(['', '']);
    expect(await duplicates(a, moved(a, 0.3))).toEqual(['A2', 'A1']);
  });
  it.each(ones)('but not %s', async (_name, two) => { expect(await duplicates(...two())).toEqual(['A2', 'A1']); });
  it('and a typed SMILES, which can’t say which it is, is the first of either', async () => {
    expect(await duplicates(cisplatin(), transplatin(), props(molfile(cisplatin())).smiles)).toEqual(['A3', 'A3', 'A1']);
  });
});

describe('the Compound Library keeps isomers with one SMILES apart', () => {
  // (with the molfile the library keeps, the one written for files)
  const entry = (c: Contents, extra: Partial<StructureIn> = {}): StructureIn => { const d = structureDoc(c, ACS_1996); return { molfile: drawnOutMolfile(d, d.atoms.keys(), { files: true }).molblock, smiles: props(molfile(c)).smiles, formula: '', mw: 0, ...extra }; };
  it.each(pairs)('%s', (_name, two) => {
    const [a, b] = two(), one = addStructures(emptyLibrary(), [entry(a, { label: '1' })], '', 1), both = addStructures(one.lib, [entry(b, { label: '2' })], '', 2);
    expect(both.added.map((c) => c.label)).toEqual(['2']);
    // each is known afterwards, and takes its own name
    const again = addStructures(both.lib, [entry(moved(b, 0.3), { name: 'second' }), entry(moved(a, 0.3), { name: 'first' })], '', 3);
    expect(again.added).toEqual([]);
    expect(again.lib.compounds.map((c) => [c.label, c.name])).toEqual([['1', 'first'], ['2', 'second']]);
    // and both at once are two
    expect(addStructures(emptyLibrary(), [entry(a), entry(b), entry(a)], '', 1).added).toHaveLength(2);
  });
  it.each(ones)('but not %s', (_name, two) => { const [a, b] = two(); expect(addStructures(emptyLibrary(), [entry(a), entry(b)], '', 1).added).toHaveLength(1); });
});

describe('what the library keeps of a compound goes with its isomer', () => {
  const both = (): LibraryData => {
    const files = (c: Contents) => { const d = structureDoc(c, ACS_1996); return drawnOutMolfile(d, d.atoms.keys(), { files: true }).molblock; };
    const s = props(molfile(cisplatin())).smiles, lib = addStructures(emptyLibrary(), [cisplatin(), transplatin()].map((c, i) => ({ molfile: files(c), smiles: s, formula: '', mw: 0, label: `${i + 1}` })), '', 1).lib;
    const spectra = (text: string) => [{ id: text, kind: 'measured', text, saved: 1 }] as unknown as LibCompound['spectra'];
    return { ...lib, compounds: lib.compounds.map((c, i) => ({ ...c, spectra: spectra(['cis report', 'trans report'][i] ?? '') })) };
  };
  it('saved NMR reports and the files it is in', () => {
    const lib = both(), s = lib.compounds[0].smiles, [cis, trans] = [molfile(moved(cisplatin(), 0.4)), molfile(moved(transplatin(), 0.4))];
    expect([cis, trans].map((m) => measuredReports({ now: lib, unreadWhy: '' }, s, m))).toEqual([['cis report'], ['trans report']]);
    const noted = noteMentions(lib, '/x/Scheme.cdxml', [{ smiles: s, label: '5', molfile: trans }], 9);
    expect(noted.compounds.map((c) => c.files.map((f) => f.label))).toEqual([[], ['5']]);
    // a file with a structure that doesn't show which it is is noted for both
    expect(noteMentions(lib, '/x/Scheme.cdxml', [{ smiles: s, label: '5' }], 9).compounds.map((c) => c.files.length)).toEqual([1, 1]);
  });
  it('and so do the files it is in when its bonds are drawn dative', () => {
    // (as the app does it: the structures found in a file's drawing, and the entries as Add to Compound Library keeps them)
    const [cis, trans] = [cisplatin(X, 'dative'), transplatin(X, 'dative')], s = props(molfile(cis)).smiles;
    const seen = (c: Contents) => structures.foundIn(structureDoc(c, ACS_1996), { kind: 'drawing' })[0], form = (c: Contents): string => (structures.isomerMolfile ?? ((f: structures.Found) => f.molblock))(seen(c));
    const entry = (c: Contents): StructureIn => { const d = structureDoc(c, ACS_1996); return { molfile: structures.libraryForms(d, { atoms: [...d.atoms.keys()], ions: [] }).molfile, smiles: s, formula: '', mw: 0 }; };
    const lib = addStructures(emptyLibrary(), [entry(cis), entry(trans)], '', 1).lib;
    expect(lib.compounds).toHaveLength(2);
    const noted = noteMentions(lib, '/x/Scheme.cdxml', [{ smiles: s, label: '5', molfile: form(moved(trans, 0.4)) }], 9);
    expect(noted.compounds.map((c) => c.files.map((f) => f.label))).toEqual([[], ['5']]);
    // Open goes to the one of the two in the file
    expect(lib.compounds.map((c) => sameIsomer([form(trans), form(cis)], c.molfile))).toEqual([1, 0]);
  });
  it('an octahedral complex laid out from its SMILES is neither isomer for sure', () => {
    const laid = smilesMolblock(RDKit, 'N[Co](N)(N)(Cl)(Cl)Cl'), s = props(molfile(octahedron(27, [7, 7, 7, 17, 17, 17]))).smiles;
    const entry = (m: string): StructureIn => ({ molfile: m, smiles: s, formula: '', mw: 0 });
    expect(laid).toBeTruthy();
    for (const l of [[7, 7, 7, 17, 17, 17], [7, 7, 17, 7, 17, 17]]) expect(addStructures(emptyLibrary(), [entry(laid as string), entry(molfile(octahedron(27, l)))], '', 1).added).toHaveLength(1);
  });
});

describe('a T-shaped metal copied from Excel is the isomer it was', () => {
  const T: P[] = [[-20, 0], [20, 0], [0, 20]];
  it('the phosphorus or the chlorine opposite the methyl group', () => {
    const a = metal(46, [6, 15, 17], T), b = metal(46, [6, 17, 15], T), s = props(molfile(a)).smiles;
    expect(props(molfile(b)).smiles).toBe(s);
    expect(sameMolecule(a, b, s)).toBe(false);
    for (const behind of [false, true]) expect(sameMolecule(a, moved(a, 0.6, behind), s)).toBe(true);
    // three at 120 degrees say nothing of which is opposite which
    const Y: P[] = [[0, -20], [17, 10], [-17, 10]];
    expect(sameMolecule(metal(46, [6, 15, 17], Y), metal(46, [6, 17, 15], Y), s)).toBe(true);
  });
});

describe('a biaryl beside a shortened label copied from Excel is the enantiomer it was', () => {
  // the biaryl's methyl group is CH(NO2)2 or CH(CH3)2, no stereocenter, and shows the side by its wedge; the butyl label has the @
  const beside = (first: At[], joins: Join[], d: Bond['display']): Contents => {
    const c = biaryl('solid', 0, { atoms: [...first, [100, 0, 6, { label: 'sBu', group: '[C@H](C)CC' }]], joins: [...joins, [9, 15 + first.length]] });
    const [from, to] = [c.atoms[13].id, c.atoms[5].id], bond = c.bonds.find((b) => [b.a1, b.a2].includes(from) && [b.a1, b.a2].includes(to))!;
    Object.assign(bond, { a1: from, a2: to, display: d });
    return c;
  };
  it('two nitro groups drawn differently on the carbon with the wedge', () => {
    const make = (d: Bond['display']) => beside(
      [[40, -60, 7, { charge: 1 }], [40, -80, 8, { charge: -1 }], [60, -60, 8], [0, -60, 7], [0, -80, 8], [-20, -60, 8]],
      [[13, 15], [15, 16], [15, 17, 2], [13, 18], [18, 19, 2], [18, 20, 2]], d);
    const [a, b] = [make('wedge'), make('hashWedge')], s = props(molfile(a)).smiles;
    expect(props(molfile(b)).smiles).toBe(s);
    expect(sameMolecule(a, b, s)).toBe(false);
    expect(sameMolecule(a, moved(a, 0.5), s)).toBe(true);
  });
});
