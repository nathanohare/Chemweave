// @vitest-environment jsdom
//
// Chemistry files and copied structures: small faults of coordinators issues 2625 and 2660. Structures and files are made here.

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, PARTIAL, type Arrow, type Atom, type Bond, type Contents } from '../src/model';
import { ACS_1996 } from '../src/style';
import { bendSide, toMolfile } from '../src/chem/molfile';
import { readCdxml } from '../src/io/cdxml';
import { MAX_PLACE } from '../src/io/far-places';
import { arrowMoreIn } from '../src/io/cdxml-more';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCml, writeCml } from '../src/io/cml';
import { insertDrawing, keepPasted } from '../src/io/clipboard';
import { addMolfile, readMolfile, readScene, sceneToDoc, writeMolFile, type FScene } from '../src/io/chem-formats';
import { sameMolecule } from '../src/io/same-molecule';
import { pageInkOf } from '../src/recognise/leftover';
import { structureMolfile } from '../src/sheet/structure-doc';
import { molProps } from '../src/chem/props';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

type At = [x: number, y: number, z?: number, rest?: Partial<Atom>];
type Join = [from: number, to: number, order?: number, display?: Bond['display'], rest?: Partial<Bond>];
const drawn = (atoms: At[], joins: Join[] = []): { doc: Doc; ids: number[] } => {
  const doc = new Doc(), ids: number[] = [];
  doc.bulk(() => {
    for (const [x, y, z = 6, rest = {}] of atoms) ids.push(doc.addAtom(x, y, z, rest).id);
    for (const [i, j, order = 1, display = 'solid', rest = {}] of joins) doc.addBond(ids[i], ids[j], order, display, rest);
  });
  return { doc, ids };
};
const contents = (doc: Doc): Contents => JSON.parse(JSON.stringify({ atoms: [...doc.atoms.values()], bonds: [...doc.bonds.values()], captions: [], arrows: [], shapes: [] })) as Contents;
const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };

describe('a label between two bonds of different lengths', () => {
  // F–CH(OH)CH2–Cl, wedged to the F
  const bent = (y: number, long: number, short: number) => smilesOf(drawn([[0, 0, 6, { label: 'CH(OH)CH2' }], [-long, 0, 9], [short, y, 17]], [[0, 1, 1, 'wedge'], [0, 2]]).doc);
  it('gives two mirror drawings two mirror structures', () => {
    // (a slight bend, and one of 2 degrees)
    for (const [long, short, y] of [[40, 20, 2.5], [20, 40, 5], [14.4, 14.4, 1.8], [40, 20, 0.7], [20, 20, 0.7]]) {
      const up = bent(-y, long, short), down = bent(y, long, short);
      expect(up, `${long} ${short}`).toMatch(/@/);
      expect([long, short, up === down]).toEqual([long, short, false]);
      // (a shallow bend is read as a deep one the same way is)
      expect([up, down]).toEqual([bent(-short / 2, long, short), bent(short / 2, long, short)]);
    }
  });
});

it('a bend whose two bonds all but fold onto each other still has a side', () => {
  const side = (y: number) => bendSide({ x: -20, y: 0 }, { x: 0, y: 0 }, { x: -20, y });
  expect([side(0.7), side(-0.7)].sort()).toEqual([-1, 1]);
});

describe('a label that is one hydrogen ion with its charge as a number', () => {
  const back = (label: string) => {
    const text = writeCdxml(drawn([[0, 0, 6, { label }]]).doc), a = [...readCdxml(text).doc.atoms.values()];
    return { node: /<n [^>]*>/.exec(text)![0], atoms: a.map((x) => [x.z, x.charge]) };
  };
  it('is that ion in a CDXML file', () => {
    for (const [label, charge] of [['H1+', 1], ['H1-', -1], ['D1+', 1], ['T1+', 1]] as const) {
      const { node, atoms } = back(label);
      expect(node, label).toContain('Element="1"');
      expect(node, label).toContain(`Charge="${charge}"`);
      // (deuterium has the mass number 2 and tritium 3: IUPAC Red Book 2005, IR-3.3.2)
      expect(/ Isotope="(\d)"/.exec(node)?.[1], label).toBe({ H: undefined, D: '2', T: '3' }[label[0]]);
      expect(atoms, label).toEqual([[1, charge]]);
    }
  });
  it('and H2+ and H3+, which are more than one atom, are still not written as one', () => {
    for (const label of ['H2+', 'H3+']) expect(back(label).node, label).not.toContain('Element=');
  });
});

describe('a metal with partial bonds to an atom and to a label', () => {
  // Ru with partial bonds to an H and to a label, CH3–CH2SiMe2, whose Si the H is on; `at`: the letter the second meets
  const made = (at?: number) => {
    const { doc } = drawn([[20, 20, 44], [40, 0, 1], [20, 0, 6, { label: 'CH2SiMe2' }], [0, 0]], [[3, 2], [2, 1, 1, 'solid', { beginAttach: 4 }], [0, 1, PARTIAL], [0, 2, PARTIAL, 'solid', at === undefined ? {} : { endAttach: at }]]);
    return writeMolFile(doc);
  };
  it('writes no one bond from two atoms that aren’t bonded to each other', () => {
    expect(made().text).not.toContain('ENDPTS');
    expect(made().notes?.join(' ')).toMatch(/partial bonds left out/);
    // (and still one from the Si–H when the line meets the Si)
    expect(made(4).text).toContain('ENDPTS=(2 ');
  });
});

it('a CML bond marked wavy by its dictRef is wavy, whatever an older look beside it says', () => {
  const cml = (bond: string) => `<cml xmlns="http://www.xml-cml.org/schema" xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"><molecule id="m1"><atomArray><atom id="a1" elementType="C" x2="0" y2="0"/><atom id="a2" elementType="N" x2="1.5" y2="0"/></atomArray><bondArray><bond atomRefs2="a1 a2" order="S"${bond}</bondArray></molecule></cml>`;
  const mark = '><bondStereo dictRef="cml:S"/></bond>';
  const opened = (x: string) => [...sceneToDoc(readScene('cml', cml(x))!, ACS_1996).doc.bonds.values()][0].display;
  for (const x of [mark, ` c4w:display="dative"${mark}`]) expect([readCml(cml(x))!.bonds[0].display, opened(x)]).toEqual(['wavy', 'wavy']);
  // (a look with no mark beside it is still read)
  expect([readCml(cml(' c4w:display="dative"/>'))!.bonds[0].display, opened(' c4w:display="dative"/>')]).toEqual(['dative', 'dative']);
});

it('a ChemDraw file with a damaged note of a stereo label’s place still opens', () => {
  const { doc, ids } = drawn([[0, 0], [14, 0], [28, 0]], [[0, 1], [1, 2]]);
  doc.edit('Label', () => doc.updateAtom(ids[1], { stereoLabel: { text: '(R)', dx: 1, dy: 2, size: 7.5, auto: true } }));
  const text = writeCdxml(doc), was = /&quot;auto&quot;:\[[^\]]*\]|"auto":\[[^\]]*\]/.exec(text)![0], quote = was.startsWith('&') ? '&quot;' : '"';
  const label = (t: string) => [...readCdxml(t).doc.atoms.values()].map((a) => a.stereoLabel).find((l) => l);
  expect(label(text)).toMatchObject({ text: '(R)', auto: true });
  for (const bad of ['{"toString":0},0,0', '[[]],null,"x"', '']) {
    const got = label(text.replace(was, `"auto":[${bad}]`.replaceAll('"', quote)));
    expect(got).toMatchObject({ text: '(R)' });
    expect(got!.auto).toBeUndefined();
  }
  // (nor does one naming the arrow a reagent is for)
  expect(() => arrowMoreIn({} as Arrow, { reagentFor: { toString: 0 } }, () => undefined)).not.toThrow();
});

describe('work that grows no faster than the drawing', () => {
  /** How often `fn` reads an array that `watch` gives, by its size. */
  const reads = (n: number, run: (watched: <T>(list: T[]) => T[]) => void): number => {
    let count = 0;
    run((list) => new Proxy(list, { get: (o, k, r) => { if (typeof k === 'string' && /^\d/.test(k)) count++; return Reflect.get(o, k, r) as unknown; } }));
    return count / n;
  };
  it('pasted ChemDraw objects from PowerPoint with the numbers of others here', () => {
    const each = (n: number) => reads(n, (watched) => {
      const kept = (say: string) => Array.from({ length: n }, (_, k) => ({ xml: `<x>${say}${k}</x>`, refs: {}, ole: k + 1 })); // bounded: n is given
      const doc = drawn(Array.from({ length: n }, (_, k): At => [k * 20, 0, 8, { ole: { id: k + 1 } } as never])).doc; // bounded: n is given
      doc.kept = watched(kept('here') as never[]);
      const src = new Doc();
      src.kept = watched(kept('there') as never[]);
      const ids = new Map([...doc.atoms.keys()].map((id) => [id, id]));
      doc.edit('Paste', () => keepPasted(doc, src, { a: ids, b: new Map(), c: new Map(), r: new Map(), s: new Map() }));
      expect(new Set([...doc.atoms.values()].map((a) => (a as { ole?: { id: number } }).ole!.id)).size).toBe(n);
      expect(doc.kept).toHaveLength(2 * n);
    });
    expect(each(200)).toBeLessThan(each(50) * 2);
  });
  it('metals saved as CML', () => {
    const each = (n: number) => reads(n, (watched) => {
      const { doc } = drawn(Array.from({ length: 2 * n }, (_, k): At => [(k >> 1) * 40 + (k % 2) * 14, 0, k % 2 ? 6 : 11]), Array.from({ length: n }, (_, k): Join => [2 * k, 2 * k + 1])); // bounded: n is given
      const c = contents(doc);
      expect(writeCml({ ...c, bonds: watched(c.bonds) }, 'x')).toContain('elementType="Na"');
    });
    expect(each(200)).toBeLessThan(each(50) * 2);
  });
  it('biaryls with a wedge written as a molfile', () => {
    let copied = 0;
    const plain = Map.prototype[Symbol.iterator];
    const ring = (x: number, y: number): At[] => Array.from({ length: 6 }, (_, k): At => [x + 14 * Math.cos(k * Math.PI / 3), y + 14 * Math.sin(k * Math.PI / 3)]); // bounded: six
    const each = (n: number) => {
      const atoms: At[] = [], joins: Join[] = [];
      for (let u = 0; u < n; u++) { // bounded: n is given
        const from = atoms.length;
        atoms.push(...ring(0, u * 60), ...ring(42, u * 60));
        for (const r of [0, 6]) for (let k = 0; k < 6; k++) joins.push([from + r + k, from + r + (k + 1) % 6, 1.5, r === 0 && k === 0 ? 'wedge' : 'solid']); // bounded: six
        joins.push([from, from + 9]);
      }
      const { doc } = drawn(atoms, joins);
      copied = 0;
      const spy = vi.spyOn(Map.prototype, Symbol.iterator).mockImplementation(function (this: Map<unknown, unknown>) { copied += this.size; return plain.call(this); } as never);
      try { toMolfile(doc, doc.atoms.keys()); } finally { spy.mockRestore(); }
      return copied / n;
    };
    expect(each(80)).toBeLessThan(each(20) * 2 + 100);
  });
  it('groups with a bond at each end read from a molfile', () => {
    const plain = Array.prototype.indexOf;
    const each = (n: number) => {
      const atoms: At[] = [], joins: Join[] = [];
      for (let u = 0; u < n; u++) { atoms.push([0, u * 40], [14, u * 40 + 8, 6, { label: 'CONH' }], [28, u * 40]); joins.push([3 * u, 3 * u + 1], [3 * u + 1, 3 * u + 2]); } // bounded: n is given
      const text = writeMolFile(drawn(atoms, joins).doc).text;
      let through = 0;
      const spy = vi.spyOn(Array.prototype, 'indexOf').mockImplementation(function (this: unknown[], x: unknown, at?: number) { const k = plain.call(this, x, at); through += k < 0 ? this.length : k; return k; } as never);
      let got;
      try { got = readMolfile(text)!; } finally { spy.mockRestore(); }
      expect(got.atoms.filter((a) => a.sym === 'CONH')).toHaveLength(n);
      return through / n;
    };
    expect(each(120)).toBeLessThan(each(30) * 2 + 20);
  });
});

describe('places extremely far apart in a file', () => {
  const carbons = (xs: number[], joins: [number, number][]): FScene => ({ mols: [{ atoms: xs.map((x) => ({ sym: 'C', x, y: 0 })), bonds: joins.map(([a, b]) => ({ a, b, order: 1 })) }], arrows: [], pluses: [], texts: [] } as unknown as FScene);
  it('two bonded atoms far off stay a bond apart', () => {
    const { doc } = sceneToDoc(carbons([0, 1, 30000, 59999, 60000], [[0, 1], [3, 4]]), ACS_1996);
    const [first, last] = [...doc.bonds.values()].map((b) => Math.abs(doc.atoms.get(b.a1)!.x - doc.atoms.get(b.a2)!.x));
    expect(first).toBeCloseTo(ACS_1996.bondLength, 3);
    expect(last).toBeCloseTo(ACS_1996.bondLength, 3);
  });
  it('one so far off that a place there has no units left is still at the limit, not among the others', () => {
    for (const far of [1e19, 1e22, 1e99]) {
      const xs = [...sceneToDoc(carbons([0, 1, 2, far], [[0, 1], [1, 2]]), ACS_1996).doc.atoms.values()].map((a) => a.x);
      expect(xs[3], String(far)).toBeGreaterThan(1e5);
      expect(xs[3], String(far)).toBeLessThanOrEqual(MAX_PLACE);
    }
  });
  it('and so do two pasted', () => {
    const line = (k: number, x: number) => `M  V30 ${k} C ${x} 0 0 0`;
    const text = ['', '  x', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', 'M  V30 COUNTS 5 2 0 0 0', 'M  V30 BEGIN ATOM', ...[0, 1, 30000, 59999, 60000].map((x, k) => line(k + 1, x)), 'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 2 1 4 5', 'M  V30 END BOND', 'M  V30 END CTAB', 'M  END', ''].join('\n');
    const doc = new Doc();
    const ids = doc.edit('Paste', () => addMolfile(doc, text, 0, 0));
    expect(Math.abs(doc.atoms.get(ids[3])!.x - doc.atoms.get(ids[4])!.x)).toBeCloseTo(doc.style.bondLength, 3);
  });
  it('a reaction laid out from its roles is put where it can be seen', () => {
    const mol = (x: number, role: string) => ({ role, atoms: [{ sym: 'C', x, y: 0 }, { sym: 'O', x: x + 1, y: 0 }], bonds: [{ a: 0, b: 1, order: 1 }] });
    const scene = { mols: [mol(30000, 'reactant'), mol(30000, 'reactant'), mol(1e8, 'product')], arrows: [], pluses: [], texts: [] } as unknown as FScene;
    const { doc } = sceneToDoc(scene, ACS_1996);
    for (const a of doc.atoms.values()) expect(Math.hypot(a.x, a.y)).toBeLessThan(2000);
  });
});

describe('a copied cell whose metal complex was drawn another way round', () => {
  const same = (a: Doc, b: Doc): boolean => {
    const [p, q] = [a, b].map((d) => molProps(RDKit, structureMolfile(contents(d), ACS_1996).molblock!)!.smiles!);
    expect(p).toBe(q);
    return sameMolecule(contents(a), contents(b), p);
  };
  const cross = (z: number, ligands: [number, Partial<Atom>?][]) => drawn([[0, 0, z], ...([[0, -14], [14, 0], [0, 14], [-14, 0]] as const).map(([x, y], k): At => [x, y, ligands[k][0], ligands[k][1] ?? {}])], [1, 2, 3, 4].map((k): Join => [0, k])).doc;
  // Four ligands round Sn(IV), Ti(IV) or Zn(II) are a tetrahedron, where any two are beside each other; cis- and trans-PtCl2(NH3)2 are
  // two compounds (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., Pearson 2014, 9.3.2 and 9.3.4)
  it('is the same compound where its metal is tetrahedral', () => {
    for (const z of [50, 32, 82, 22]) expect([z, same(cross(z, [[6], [6], [17], [17]]), cross(z, [[6], [17], [6], [17]]))]).toEqual([z, true]);
  });
  it('and still another where the metal has a lone pair, as tin(II) has', () => {
    const [cl, br]: [number, Partial<Atom>?][] = [[17], [35]];
    const tin = (l: [number, Partial<Atom>?][], charge: number) => { const d = cross(50, l); d.edit('Charge', () => { d.updateAtom([...d.atoms.keys()][0], { charge }); }); return d; };
    expect(same(tin([cl, cl, br, br], -2), tin([cl, br, cl, br], -2))).toBe(false);
    expect(same(tin([cl, cl, br, br], 0), tin([cl, br, cl, br], 0))).toBe(true);
  });
  it('and still another where a neutral ligand typed as a label gives the pair, along a plain line', () => {
    const amine: [number, Partial<Atom>] = [7, { label: 'NH3' }];
    for (const z of [50, 82]) expect([z, same(cross(z, [amine, amine, [17], [17]]), cross(z, [amine, [17], amine, [17]]))]).toEqual([z, false]);
    // (zinc has ten d electrons and no lone pair: Zn(NH3)2Cl2 is a tetrahedron)
    expect(same(cross(30, [amine, amine, [17], [17]]), cross(30, [amine, [17], amine, [17]]))).toBe(true);
  });
  it('and still another where a neutral ligand is drawn out, along a plain line', () => {
    /** A metal with two of these ligands (their atoms outward from it, and the bonds in them) and two chlorines, beside each other or across. */
    const complex = (z: number, ligand: At[], joins: Join[], across: boolean) => {
      const atoms: At[] = [[0, 0, z]], bonds: Join[] = [], turn = ([x, y]: readonly [number, number], k: number) => [[x, y], [-y, x], [-x, -y], [y, -x]][k];
      for (const k of [0, 1, 2, 3]) {
        const from = atoms.length;
        if (k === 0 || k === (across ? 2 : 1)) {
          for (const [x, y, e, more] of ligand) { const [u, v] = turn([x, y], k); atoms.push([u, v, e, more ?? {}]); }
          for (const [a, b, ...rest] of joins) bonds.push([from + a, from + b, ...rest] as Join);
        } else { const [u, v] = turn([14, 0], k); atoms.push([u, v, 17]); }
        bonds.push([0, from]);
      }
      return drawn(atoms, bonds).doc;
    };
    const amine: [At[], Join[]] = [[[14, 0, 7], [28, 0, 6], [20, 12, 6], [20, -12, 6]], [[0, 1], [0, 2], [0, 3]]];
    const ether: [At[], Join[]] = [[[14, 0, 8], [24, 8, 6], [24, -8, 6]], [[0, 1], [0, 2]]];
    const carbonyl: [At[], Join[]] = [[[14, 0, 6], [28, 0, 8]], [[0, 1, 3]]];
    const carbene: [At[], Join[]] = [[[14, 0, 6], [22, 11, 7], [22, -11, 7], [36, 7, 6], [36, -7, 6], [18, 25, 6], [18, -25, 6]], [[0, 1], [0, 2], [1, 3], [2, 4], [3, 4, 2], [1, 5], [2, 6]]];
    const apart: [At[], Join[]] = [[[14, 0, 6, { charge: -1 }], [28, 0, 7, { charge: 1 }], [42, 0, 6]], [[0, 1, 3], [1, 2]]];
    const oxide = (y = 8, z = 7): [At[], Join[]] => [[[14, 0, y, { charge: -1 }], [28, 0, z, { charge: 1 }], [42, 0, 6], [28, 12, 6], [28, -12, 6]], [[0, 1], [1, 2], [1, 3], [1, 4]]];
    const arrow = (z: number, y = 8): [At[], Join[]] => [[[14, 0, y], [28, 0, z], [42, 0, 6], [28, 12, 6], [28, -12, 6]], [[1, 0, 1, 'dative'], [1, 2], [1, 3], [1, 4]]];
    const amide: [At[], Join[]] = [[[14, 0, 7], [24, 8, 6], [24, -8, 6]], [[0, 1], [0, 2]]];
    for (const z of [50, 82]) for (const [name, l] of [['amine', amine], ['ether', ether], ['carbonyl', carbonyl], ['carbene', carbene], ['isocyanide', apart], ['N-oxide', oxide()], ['N-oxide with an arrow', arrow(7)], ['phosphine oxide with an arrow', arrow(15)],
      // (and their sulfur and selenium kin: Me3P=S, Me3As=S, Me3P=Se and Me3N–S)
      ...([[16, 15], [16, 33], [34, 15], [16, 7]] as const).flatMap(([y, x]) => [[`${y} on ${x}`, oxide(y, x)], [`${y} on ${x} with an arrow`, arrow(x, y)]] as const)] as const) expect([z, name, same(complex(z, ...l, false), complex(z, ...l, true))]).toEqual([z, name, false]);
    // (an amide's N shares its electron: Sn(NMe2)2Cl2 is tin(IV), a tetrahedron)
    expect(same(complex(50, ...amide, false), complex(50, ...amide, true))).toBe(true);
  });
  it.each([['an atom', 7, undefined, 50, undefined], ['a label', 7, 'N', 50, undefined], ['a phosphine typed as a label', 15, 'PPh3', 50, undefined], ['a metal with labels', 50, undefined, 7, 'NH3']] as const)('is told in a moment where %s has very many bonds', (_name, z, label, far, farLabel) => {
    const n = 20_000, doc = new Doc();
    doc.bulk(() => { const hub = doc.addAtom(0, 0, z, { label }).id; for (let i = 0; i < n; i++) doc.addBond(hub, doc.addAtom(20 + i, 14, far, { label: farLabel }).id, 1); });
    const c = contents(doc), from = performance.now();
    sameMolecule(c, structuredClone(c), 'x');
    expect(performance.now() - from).toBeLessThan(10_000);
  }, 60_000);
  it('and still another where it is square planar', () => {
    const amine: [number, Partial<Atom>] = [7, { label: 'NH3' }];
    expect(same(cross(78, [amine, amine, [17], [17]]), cross(78, [amine, [17], amine, [17]]))).toBe(false);
  });
});

describe('a structure drawn in the gray of a card elsewhere on the page', () => {
  const W = 600, H = 400;
  const page = (card: boolean) => {
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    const box = (x1: number, y1: number, x2: number, y2: number, v: number) => { for (let y = y1; y < y2; y++) for (let x = x1; x < x2; x++) data.fill(v, (y * W + x) * 4, (y * W + x) * 4 + 3); };
    // (a square drawn in thin gray lines)
    for (const [x1, y1, x2, y2] of [[40, 40, 140, 42], [40, 140, 142, 142], [40, 40, 42, 140], [140, 40, 142, 140]]) box(x1, y1, x2, y2, 0xaa);
    if (card) { box(300, 100, 580, 380, 0xaa); box(340, 200, 540, 203, 0); }
    return pageInkOf({ width: W, height: H, data } as never, 6);
  };
  const ink = (on: Uint8Array, x1: number, x2: number) => { let n = 0; for (let y = 0; y < H; y++) for (let x = x1; x < x2; x++) n += on[y * W + x]; return n; };
  it('is still ink, and the card is still paper', () => {
    const alone = ink(page(false), 0, 200), on = page(true);
    expect(alone).toBeGreaterThan(300);
    expect(ink(on, 0, 200)).toBe(alone);
    expect(ink(on, 290, W)).toBe(600);
  });
});

it('insertDrawing still renumbers a pasted object that is another one', () => {
  const make = (xml: string) => { const { doc } = drawn([[0, 0, 8, { ole: { id: 1 } } as never]]); doc.edit('Keep', () => doc.addKept([{ xml, refs: {}, ole: 1 } as never])); return doc; };
  const here = make('<a/>');
  here.edit('Paste', () => { insertDrawing(here, make('<b/>'), 30, 0); insertDrawing(here, make('<a/>'), 60, 0); });
  const ids = [...here.atoms.values()].map((a) => (a as { ole?: { id: number } }).ole!.id);
  expect([ids[0], ids[1] > 1, ids[2]]).toEqual([1, true, 1]);
  expect(here.kept.map((k) => k.xml).sort()).toEqual(['<a/>', '<b/>']);
});
