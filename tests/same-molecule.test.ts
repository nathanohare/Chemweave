// @vitest-environment jsdom
//
// Whether two drawings with one SMILES are the same molecule (src/io/same-molecule.ts), which the Excel reader asks before a
// copied cell gets a structure back. Every pair is drawn here and checked to have one SMILES. That the pairs of the first list
// are different molecules is from the IUPAC recommendations: cis and trans at a square planar metal from the Red Book 2005,
// IR-9.3.3.3; the enantiomers of allenes and of hindered biaryls from the 2013 recommendations, P-93.4.2.2.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Atom, type Bond, type Contents, type Shape } from '../src/model';
import { ACS_1996 } from '../src/style';
import { structureMolfile } from '../src/sheet/structure-doc';
import { molProps } from '../src/chem/props';
import { sameMolecule } from '../src/io/same-molecule';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

type P = [number, number];
type At = [x: number, y: number, z?: number, rest?: Partial<Atom>];
type Join = [from: number, to: number, order?: number, display?: Bond['display']];
const drawn = (atoms: At[], joins: Join[], shapes: Partial<Shape>[] = []): Contents => {
  const d = new Doc();
  d.begin('Draw');
  const ids = atoms.map(([x, y, z = 6, rest = {}]) => { const a = d.addAtom(x, y); d.updateAtom(a.id, { z, ...rest }); return a.id; });
  for (const [i, j, order = 1, display = 'solid'] of joins) d.addBond(ids[i], ids[j], order, display);
  d.commit();
  const out = { atoms: [...d.atoms.values()], bonds: [...d.bonds.values()], captions: [], arrows: [], shapes: shapes.map((s, n) => ({ id: 1000 + n, kind: 'bracket', bracket: 'square', ...s }) as Shape) };
  return JSON.parse(JSON.stringify(out)) as Contents;
};
const smiles = (c: Contents) => {
  const m = structureMolfile(c, ACS_1996).molblock;
  expect(m).toBeTruthy();
  return molProps(RDKit, m!)!.smiles!;
};
const same = (a: Contents, b: Contents): boolean => {
  const s = smiles(a);
  expect(smiles(b)).toBe(s);
  const got = sameMolecule(a, b, s);
  expect(sameMolecule(JSON.parse(JSON.stringify(b)) as Contents, JSON.parse(JSON.stringify(a)) as Contents, s)).toBe(got);
  return got;
};

/** The places of a ring of six round a middle, the first at the right. */
const six = (x: number, y: number, first = 0): P[] => Array.from({ length: 6 }, (_, i) => { const t = first + (i * Math.PI) / 3; return [x + 20 * Math.cos(t), y + 20 * Math.sin(t)]; });
const benzene = (from: number, kekule = 0): Join[] => Array.from({ length: 6 }, (_, i): Join => [from + i, from + ((i + 1) % 6), (i + kekule) % 2 ? 2 : 1]);
const FLIPPED: Partial<Record<Bond['display'], Bond['display']>> = { wedge: 'hashWedge', hashWedge: 'wedge', bold: 'hash', hash: 'bold' };
const opposite = (joins: Join[]): Join[] => joins.map(([i, j, o, d]) => [i, j, o, (d && FLIPPED[d]) ?? d]);

const C5: At[] = [[0, 0], [17, 10], [37, 10], [57, 10], [74, 0]];
/** 2,3-Pentadiene, with a methyl group's bond towards the reader or away. */
const allene = (...bond: Join) => drawn(C5, [[0, 1], [1, 2, 2], [2, 3, 2], bond]);
/** 2,2',6-Trisubstituted biphenyl: 2-chloro-2'-fluoro-6-methyl, with one ring's near side shown. */
const biaryl = (side: Join[]) => {
  const [a, b] = [six(0, 0), six(60, 0, Math.PI)];
  const atoms: At[] = [...a, ...b].map(([x, y]): At => [x, y]);
  atoms.push([a[1][0] * 2, a[1][1] * 2, 17], [a[5][0] * 2, a[5][1] * 2], [60 + (b[1][0] - 60) * 2, b[1][1] * 2, 9]);
  const joins: Join[] = [...benzene(0), ...benzene(6), [0, 6], [1, 12], [5, 13], [7, 14]];
  return drawn(atoms, joins.map((k) => side.find((s) => (s[0] === k[0] && s[1] === k[1]) || (s[1] === k[0] && s[0] === k[1])) ?? k));
};
/** 4-Methylcyclohexylideneethane, chiral like an allene. */
const alkylidene = (d: Bond['display']) => drawn([...six(0, 0).map(([x, y]): At => [x, y]), [40, 0], [50, 17], [-40, 0]], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [0, 6, 2], [6, 7], [3, 8, 1, d]]);
const SQUARE: P[] = [[-14, -14], [14, -14], [14, 14], [-14, 14]];
const square = (ligands: number[], display: Bond['display'] = 'solid', at = SQUARE) => drawn([[0, 0, 78], ...ligands.map((z, i): At => [...at[i], z])], ligands.map((z, i): Join => (z === 7 ? [i + 1, 0, 1, display] : [0, i + 1])));
const acid = (first: Partial<Atom>, second: Partial<Atom>) => drawn([[0, 0], [17, 10], [17, 30, 8, first], [34, 0, 8, second]], [[0, 1], [1, 2, 2], [1, 3]]);
/** 2-(2-Aminoethoxy)ethanol, H2N-CH2CH2-O-CH2CH2-OH, with brackets from one place to another. */
const CHAIN: At[] = [[0, 0, 7], [20, 10], [40, 0], [60, 10, 8], [80, 0], [100, 10], [120, 0, 8]];
const unit = (from: number, to: number, rest: Partial<Shape> = {}) => drawn(CHAIN, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]], [{ pair: true, repeat: 'n', x1: from * 20 - 10, y1: -10, x2: from * 20 - 10, y2: 20, ...rest }, { repeat: undefined, x1: to * 20 + 10, y1: 20, x2: to * 20 + 10, y2: -10 }].map((s, i) => ({ ...s, pair: undefined, bracketPair: 1, ...(i ? {} : { repeat: undefined }), ...(i ? { repeat: 'n' } : {}) })));
/** Water beside ethanol's hydroxy group or its CH3, a hydrogen or partial bond to one. */
const beside = (to: number, order: number, display: Bond['display']) => drawn([[0, 0], [17, 10], [34, 0, 8], [17, 40, 8]], [[0, 1], [1, 2], [3, to, order, display]]);
/** cis-Dichlorobis(ethane-1,2-diamine)cobalt: one chelate towards the reader's right or left. */
const chelate = (d: Bond['display'], e: Bond['display']) => drawn(
  [[0, 0, 27], [0, -20, 17], [-20, 0, 17], [17, -10, 7], [34, 0], [30, 15], [14, 12, 7], [0, 20, 7], [-14, 30], [-25, 20], [-14, 10, 7]],
  [[0, 1], [0, 2], [0, 3, 1, d], [3, 4], [4, 5], [5, 6], [0, 6, 1, e], [0, 7], [7, 8], [8, 9], [9, 10], [0, 10]]);

describe('different molecules with one SMILES are told apart', () => {
  const pairs: [string, () => [Contents, Contents]][] = [
    ['cisplatin and transplatin', () => [square([7, 7, 17, 17]), square([7, 17, 7, 17])]],
    ['cisplatin and transplatin with dative bonds', () => [square([7, 7, 17, 17], 'dative'), square([7, 17, 7, 17], 'dative')]],
    ['the forms of a chelate drawn with wedges', () => [chelate('wedge', 'hashWedge'), chelate('hashWedge', 'wedge')]],
    ...(['wedge', 'bold', 'dash'] as const).flatMap((d): [string, () => [Contents, Contents]][] => {
      const other = d === 'dash' ? 'bold' : FLIPPED[d]!;
      return [
        [`the enantiomers of an allene, ${d} from the double bond`, () => [allene(3, 4, 1, d), allene(3, 4, 1, other)]],
        [`the enantiomers of an allene, ${d} from the methyl group`, () => [allene(4, 3, 1, d), allene(4, 3, 1, other)]],
      ];
    }),
    ['the enantiomers of a biaryl, wedges in one ring', () => { const w: Join[] = [[1, 0, 1, 'wedge'], [2, 1, 2]]; return [biaryl(w), biaryl(opposite(w))]; }],
    ['the enantiomers of a biaryl, a bold ring edge', () => [biaryl([[1, 12, 1, 'bold']]), biaryl([[1, 12, 1, 'hash']])]],
    ['the enantiomers of a biaryl, a wedge from a group on it', () => [biaryl([[12, 1, 1, 'wedge']]), biaryl([[12, 1, 1, 'hashWedge']])]],
    ['the enantiomers of an alkylidenecyclohexane', () => [alkylidene('wedge'), alkylidene('hashWedge')]],
    ['brackets round other atoms of one chain', () => [unit(1, 3), unit(3, 5)]],
    ['atom map numbers on the other oxygen of an acid', () => [acid({ mapNo: 1 }, { mapNo: 2 }), acid({ mapNo: 2 }, { mapNo: 1 })]],
    ['hydrogen bonds to other atoms', () => [beside(2, 1, 'hydrogen'), beside(1, 1, 'hydrogen')]],
    ['ionic bonds to other atoms', () => [beside(2, 1, 'ionic'), beside(1, 1, 'ionic')]],
  ];
  // an axis beside a stereocenter whose own @ in the SMILES no bond of the drawing explains
  const withCenter = (c: Contents, add: (from: number) => [At[], Join[]]): Contents => {
    const d = new Doc();
    d.restoreContents(c);
    d.begin('Add');
    const ids = [...d.atoms.keys()], [atoms, joins] = add(ids.length);
    for (const [x, y, z = 6, rest = {}] of atoms) { const a = d.addAtom(x, y); d.updateAtom(a.id, { z, ...rest }); ids.push(a.id); }
    for (const [i, j, order = 1, display = 'solid'] of joins) d.addBond(ids[i], ids[j], order, display);
    d.commit();
    return JSON.parse(JSON.stringify({ ...c, atoms: [...d.atoms.values()], bonds: [...d.bonds.values()] })) as Contents;
  };
  const fused = (n: number): [At[], Join[]] => [[[100, 0, 6, { hDot: 'dot' }], [120, 10], [120, -10, 8], [140, 20]], [[9, n], [n, n + 1], [n, n + 2], [n + 1, n + 3]]];
  pairs.push(['the enantiomers of a biaryl with a stereocenter shown by its hydrogen dot', () => [withCenter(biaryl([[1, 12, 1, 'bold']]), fused), withCenter(biaryl([[1, 12, 1, 'hash']]), fused)]]);
  pairs.push(['the enantiomers of a biaryl with a stereocenter shown by a wedge', () => {
    const add = (n: number): [At[], Join[]] => { const [a, j] = fused(n); return [a.map(([x, y, z]): At => [x, y, z]), j.map((k, i) => (i === 2 ? [k[0], k[1], 1, 'wedge'] : k))]; };
    return [withCenter(biaryl([[1, 12, 1, 'bold']]), add), withCenter(biaryl([[1, 12, 1, 'hash']]), add)];
  }]);
  // four ligands and a lone pair or two: not a tetrahedron (VSEPR; polyhedral symbols SS-4 and SP-4, Red Book 2005, IR-9.3.2.1)
  for (const [name, z, charge] of [['xenon', 54, 0], ['iodine', 53, -1], ['selenium', 34, 0], ['tellurium', 52, 0], ['sulfur', 16, 0]] as const) {
    const four = (l: number[]) => drawn([[0, 0, z, { charge }], ...l.map((q, i): At => [...SQUARE[i], q])], l.map((_, i): Join => [0, i + 1]));
    pairs.push([`cis and trans round four-coordinate ${name}`, () => [four([9, 9, 17, 17]), four([9, 17, 9, 17])]]);
  }
  pairs.push(['two pairs of brackets of one size round other atoms of a ring', () => {
    const around = (x1: number, y1: number, x2: number, y2: number, n: number): Partial<Shape>[] => (x2 - x1 > y2 - y1
      ? [{ x1, y1, x2: x1, y2 }, { x1: x2, y1: y2, x2, y2: y1 }] : [{ x1, y1, x2: x1, y2 }, { x1: x2, y1: y2, x2, y2: y1 }]).map((s, i) => ({ ...s, bracketPair: 1000 + 2 * n + (i ? 0 : 1), ...(i ? { repeat: 'n' } : {}) }));
    const ring = (shapes: Partial<Shape>[]) => drawn([[0, 0], [40, 0], [40, 40], [0, 40], [-15, -5, 9], [55, -5, 17], [55, 45, 35]], [[0, 1], [1, 2], [2, 3], [3, 0], [0, 4], [1, 5], [2, 6]], shapes);
    return [ring([...around(-5, -10, 45, 10, 0), ...around(-5, 30, 45, 42, 1)]), ring([...around(-5, -10, 10, 42, 0), ...around(30, -10, 45, 42, 1)])];
  }]);
  pairs.push(['a chlorine that may be on either of two places of a ring, other places in the other', () => {
    const on = (to: number[]) => {
      const c = drawn([...six(0, 0).map(([x, y]): At => [x, y]), [-40, 0, 9], [30, 30], [50, 45, 17]], [...benzene(0), [3, 6], [7, 8]]);
      Object.assign(c.atoms[7], { multi: to.map((i) => c.atoms[i].id), variable: true });
      return c;
    };
    return [on([1, 2]), on([0, 1])];
  }]);
  pairs.push(['a chlorine on places 1 and 2 or 1 and 4 of a ring alike all round', () => {
    const on = (to: number[]) => {
      const c = drawn([...six(0, 0).map(([x, y]): At => [x, y]), [30, 30], [50, 45, 17]], [...benzene(0), [6, 7]]);
      Object.assign(c.atoms[6], { multi: to.map((i) => c.atoms[i].id), variable: true });
      return c;
    };
    return [on([0, 1]), on([0, 3])];
  }]);
  // a biaryl shown by its bond to a cyclohexyl group or an amine, no stereocenter, beside a label with one of its own (its @ explained by no bond)
  for (const group of ['cyclohexyl', 'ethyl(methyl)amino'] as const) for (const d of ['wedge', 'bold'] as const) {
    pairs.push([`the enantiomers of a biaryl shown by a ${d} bond to ${group === 'cyclohexyl' ? 'a' : 'an'} ${group} group`, () => {
      const side = (display: Bond['display']) => withCenter(biaryl([]), (n) => {
        // (on the methyl group's place, 13, which becomes the group's first atom)
        const atoms: At[] = group === 'cyclohexyl' ? [[40, -60], [40, -80], [20, -90], [0, -80], [0, -60]] : [[40, -60], [0, -60], [-17, -70]];
        const joins: Join[] = group === 'cyclohexyl' ? [[13, n], [n, n + 1], [n + 1, n + 2], [n + 2, n + 3], [n + 3, n + 4], [n + 4, 13]] : [[13, n], [13, n + 1], [n + 1, n + 2]];
        const m = n + atoms.length;
return [[...atoms, [100, 0, 6, { label: 'sBu', group: '[C@H](C)CC' }]], [...joins, [9, m]]];
      });
      const make = (display: Bond['display']) => {
        const c = side(display), bond = c.bonds.find((b) => [b.a1, b.a2].includes(c.atoms[13].id) && [b.a1, b.a2].includes(c.atoms[5].id))!;
        if (group !== 'cyclohexyl') c.atoms[13].z = 7;
        Object.assign(bond, { a1: c.atoms[13].id, a2: c.atoms[5].id, display });
        expect(smiles(c)).toContain('@');
        return c;
      };
      return [make(d), make(FLIPPED[d]!)];
    }]);
  }
  // the same bond to a group whose first atom has unlike branches but is flat, or has two hydrogens, so the SMILES gives it no @
  for (const [name, first, one, two] of [
    ['a chloro(methyl)boron', { z: 5 }, 6, 17], ['a fluoro(hydroxy)boron', { z: 5 }, 8, 9], ['an antimony with a methyl and a chlorine', { z: 51 }, 6, 17],
    ['an aluminum with a methyl and a chlorine', { z: 13 }, 6, 17], ['a carbocation', { z: 6, charge: 1 }, 6, 8], ['a carbanion', { z: 6, charge: -1 }, 6, 8], ['a CH2OH with one hydrogen drawn', { z: 6 }, 1, 8],
  ] as const) {
    pairs.push([`the enantiomers of a biaryl shown by a wedge bond to ${name}`, () => {
      const make = (display: Bond['display']) => {
        const c = withCenter(biaryl([]), (n) => [[[40, -60, one], [0, -60, two], [100, 0, 6, { label: 'sBu', group: '[C@H](C)CC' }]], [[13, n], [13, n + 1], [9, n + 2]]]);
        Object.assign(c.atoms[13], first);
        const bond = c.bonds.find((b) => [b.a1, b.a2].includes(c.atoms[13].id) && [b.a1, b.a2].includes(c.atoms[5].id))!;
        Object.assign(bond, { a1: c.atoms[13].id, a2: c.atoms[5].id, display });
        expect(smiles(c)).toContain('@');
        return c;
      };
      return [make('wedge'), make('hashWedge')];
    }]);
  }
  for (const [name, two] of pairs) it(name, () => { const [a, b] = two(); expect(same(a, b)).toBe(false); });

  // selenoxides and arsine oxides: the SMILES has no stereocenter there
  it.each([34, 52, 33, 51])('the wedges of an oxide of element %i', (z) => {
    const oxide = (d: Bond['display']) => drawn([[0, 0, z], [0, 20, 8], [-17, -10], [17, -10], [34, 0], ...(z === 33 || z === 51 ? [[-17, 12, 9] as At] : [])], [[0, 1, 2], [0, 2, 1, d], [0, 3], [3, 4], ...(z === 33 || z === 51 ? [[0, 5] as Join] : [])]);
    const [a, b] = [oxide('wedge'), oxide('hashWedge')], s = smiles(a);
    // (told by the SMILES where the engine does write one)
    expect(smiles(b) === s && sameMolecule(a, b, s)).toBe(false);
  });
});

describe('one molecule drawn another way is the same', () => {
  const moved = (c: Contents, turn: number, size: number, flip = false, jitter = 0): Contents => {
    const go = (x: number, y: number, n = 0) => { const v = flip ? -y : y, k = jitter * (n % 2 ? 1 : -1); return [100 + size * (x * Math.cos(turn) - v * Math.sin(turn)) + k, -40 + size * (x * Math.sin(turn) + v * Math.cos(turn)) + k]; };
    return { ...c, atoms: c.atoms.map((a, n) => { const [x, y] = go(a.x, a.y, n); return { ...a, x, y }; }).reverse(), bonds: c.bonds.map((b) => ({ ...b, display: flip ? FLIPPED[b.display] ?? b.display : b.display })),
      shapes: c.shapes.map((s) => { let [x1, y1] = go(s.x1, s.y1), [x2, y2] = go(s.x2, s.y2); if (flip) [x1, y1, x2, y2] = [x2, y2, x1, y1]; return { ...s, x1, y1, x2, y2 }; }) };
  };
  const kinds: [string, () => Contents][] = [
    ['cisplatin', () => square([7, 7, 17, 17])],
    ['a chelate', () => chelate('wedge', 'hashWedge')],
    ['an allene', () => allene(3, 4, 1, 'wedge')],
    ['a biaryl', () => biaryl([[1, 12, 1, 'bold']])],
    ['a repeat unit', () => unit(1, 3)],
    ['numbered atoms', () => acid({ mapNo: 1 }, { mapNo: 2 })],
    ['1-phenylethanol with its wedge from the ring', () => drawn([...six(0, 0).map(([x, y]): At => [x, y]), [40, 0], [50, 17], [50, -17, 8]], [...benzene(0), [0, 6, 1, 'wedge'], [6, 7], [6, 8]])],
  ];
  for (const [name, make] of kinds) {
    it(`${name}: moved, turned, sized or turned over`, () => {
      const a = make();
      for (const turn of [0, 0.4, Math.PI / 2, 2.5]) for (const size of [0.5, 1, 2.2]) for (const flip of [false, true]) expect(same(a, moved(a, turn, size, flip, 0.05)), `${turn} ${size} ${flip}`).toBe(true);
    });
  }
  it('cisplatin with one plain bond drawn from its other end', () => {
    const a = square([7, 7, 17, 17]), b = square([7, 7, 17, 17]), bond = b.bonds.find((x) => b.atoms.find((q) => q.id === x.a2)?.z === 17)!;
    [bond.a1, bond.a2] = [bond.a2, bond.a1];
    expect(same(a, b)).toBe(true);
  });
  it('a sulfone and a perchlorate ester, tetrahedral, with their groups in another order', () => {
    const four = (z: number, l: [number, number][]) => drawn([[0, 0, z], ...l.map(([q], i): At => [...SQUARE[i], q])], l.map(([, order], i): Join => [0, i + 1, order]));
    expect(same(four(16, [[8, 2], [8, 2], [6, 1], [6, 1]]), four(16, [[8, 2], [6, 1], [8, 2], [6, 1]]))).toBe(true);
    expect(same(four(17, [[8, 2], [8, 2], [8, 2], [8, 1]]), four(17, [[8, 2], [8, 1], [8, 2], [8, 2]]))).toBe(true);
  });
  it('cisplatin with its ligands on a cross or a rectangle', () => {
    const a = square([7, 7, 17, 17]);
    expect(same(a, square([7, 7, 17, 17], 'solid', [[-20, 0], [0, -20], [20, 0], [0, 20]]))).toBe(true);
    expect(same(a, square([17, 7, 7, 17], 'solid', [[-20, -8], [20, -8], [20, 8], [-20, 8]]))).toBe(true);
  });
  it('a salt whose hexafluorophosphate is drawn flat or with wedges', () => {
    const star = (deep: boolean) => { const at = six(0, 0, 0.5); return drawn([[0, 0, 15, { charge: -1 }], ...at.map(([x, y]): At => [x, y, 9])], at.map((_, i): Join => [0, i + 1, 1, deep && i % 3 === 0 ? 'wedge' : deep && i % 3 === 1 ? 'hashWedge' : 'solid'])); };
    expect(same(star(false), moved(star(false), 0.3, 1.4))).toBe(true);
    expect(same(star(true), moved(star(true), 0.3, 1.4))).toBe(true);
  });
  it('tetramethylammonium drawn flat or with wedges', () => {
    const salt = (deep: boolean) => drawn([[0, 0, 7, { charge: 1 }], [-20, 0], [20, 0], [0, -20], [0, 20]], [[0, 1], [0, 2], [0, 3, 1, deep ? 'wedge' : 'solid'], [0, 4, 1, deep ? 'hashWedge' : 'solid']]);
    expect(same(salt(false), salt(true))).toBe(true);
  });
  it('chlorotrimethylstannane drawn with other angles', () => {
    const tin = (at: P[]) => drawn([[0, 0, 50], ...at.map(([x, y], i): At => [x, y, i ? 6 : 17])], [[0, 1], [0, 2], [0, 3], [0, 4]]);
    expect(same(tin([[0, -20], [-20, 0], [20, 0], [0, 20]]), tin([[20, 0], [-10, 17], [-20, 0], [-10, -17]]))).toBe(true);
  });
  it('benzene in brackets, in its other Kekulé form', () => {
    const ring = (k: number) => drawn(six(0, 0).map(([x, y]): At => [x, y]), benzene(0, k), [{ x1: -30, y1: 30, x2: -30, y2: -30, bracketPair: 1 }, { x1: 30, y1: -30, x2: 30, y2: 30, bracketPair: 1 }]);
    expect(same(ring(0), ring(1))).toBe(true);
  });
  it('an N-oxide with its arrow or its charges', () => {
    const oxide = (arrow: boolean) => drawn([[0, 0, 7, { charge: arrow ? 0 : 1, mapNo: 1 }], [20, 0, 8, { charge: arrow ? 0 : -1 }], [-20, 0], [0, 20], [0, -20]], [[0, 1, 1, arrow ? 'dative' : 'solid'], [0, 2], [0, 3], [0, 4]]);
    expect(same(oxide(true), oxide(false))).toBe(true);
  });
});

describe('damaged and very large structures', () => {
  it('a saved part with something else in its lists is read without an error', () => {
    const a = square([7, 7, 17, 17]);
    for (const bad of [[null], 5, {}, [3, 'x'], null]) {
      const b = { ...a, shapes: bad, captions: bad, arrows: bad } as unknown as Contents;
      expect(sameMolecule(a, b, 'x')).toBe(true);
      expect(sameMolecule({ ...a, atoms: bad } as unknown as Contents, { ...a, bonds: bad } as unknown as Contents, 'x')).toBe(false);
    }
  });
  it('a chain of 3,000 labeled atoms and a ring of 2,000 like atoms are compared in a moment', () => {
    const chain = (first: string, last: string) => drawn(Array.from({ length: 3000 }, (_, i): At => [i * 17, i % 2 ? 10 : 0, 6, i === 0 ? { label: first } : i === 2999 ? { label: last } : {}]), Array.from({ length: 2999 }, (_, i): Join => [i, i + 1, 1]));
    const ring = (d: Bond['display']) => drawn(Array.from({ length: 2000 }, (_, i): At => [6000 * Math.cos((i * Math.PI) / 1000), 6000 * Math.sin((i * Math.PI) / 1000)]), Array.from({ length: 2000 }, (_, i): Join => [i, (i + 1) % 2000, 1, i ? 'solid' : d]));
    const [a, b, c, e, f] = [chain('R1', 'R2'), chain('R2', 'R1'), chain('R1', 'R2'), ring('bold'), ring('bold')], from = performance.now();
    // (R1 to R2 the other way is the same chain, turned over)
    expect([sameMolecule(a, b, '*'), sameMolecule(a, c, '*'), sameMolecule(e, f, 'C')]).toEqual([true, true, true]);
    expect(performance.now() - from).toBeLessThan(15_000);
  });
});
