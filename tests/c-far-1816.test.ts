// @vitest-environment jsdom
//
// A file with something extremely far from the page opens at once, with it brought closer and a note that says so
// (coordinators #1816). Every file is written here. (no source needed: places on the page, no chemistry)

import { describe, expect, it, vi } from 'vitest';
import { readCdxml, chemDrawNotes } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { addMolfile, queryNotes, readScene, sceneToDoc, type ChemFormat, type QueryCounts } from '../src/io/chem-formats';
import { readCml } from '../src/io/cml';
import { crossingBonds } from '../src/chem/crossing';
import { ACS_1996 } from '../src/style';
import { Doc } from '../src/model';

/** Farther than this nothing is read. */
const MOST = 1e6;

// Butane with an oxygen on its second carbon, the oxygen `x` across: a file of each kind.
const V3 = (x: string) => `
  test

  0  0  0     0  0            999 V3000
M  V30 BEGIN CTAB
M  V30 COUNTS 5 4 0 0 0
M  V30 BEGIN ATOM
M  V30 1 C 0 0 0 0
M  V30 2 C 1.5 0 0 0
M  V30 3 O ${x} 0 0 0
M  V30 4 C 1.5 1.5 0 0
M  V30 5 C 0 1.5 0 0
M  V30 END ATOM
M  V30 BEGIN BOND
M  V30 1 1 1 2
M  V30 2 1 2 3
M  V30 3 1 2 4
M  V30 4 1 4 5
M  V30 END BOND
M  V30 END CTAB
M  END
`;
const MOLECULE = (x: string) => `<atomArray><atom id="a1" elementType="C" x2="0" y2="0"/><atom id="a2" elementType="C" x2="1.5" y2="0"/><atom id="a3" elementType="O" x2="${x}" y2="0"/><atom id="a4" elementType="C" x2="1.5" y2="1.5"/><atom id="a5" elementType="C" x2="0" y2="1.5"/></atomArray><bondArray><bond id="b1" atomRefs2="a1 a2" order="1"/><bond id="b2" atomRefs2="a2 a3" order="1"/><bond id="b3" atomRefs2="a2 a4" order="1"/><bond id="b4" atomRefs2="a4 a5" order="1"/></bondArray>`;
const FILES: [ChemFormat, (x: string) => string][] = [
  ['mol', V3],
  ['sdf', (x) => `${V3(x)}$$$$\n`],
  ['mrv', (x) => `<cml><MDocument><MChemicalStruct><molecule molID="m1">${MOLECULE(x)}</molecule></MChemicalStruct></MDocument></cml>`],
  ['cml', (x) => `<cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1">${MOLECULE(x)}</molecule></cml>`],
  ['ket', (x) => `{"root":{"nodes":[{"$ref":"mol0"},{"type":"arrow","data":{"mode":"open-angle","pos":[{"x":0,"y":3,"z":0},{"x":${x},"y":3,"z":0}]}}]},"mol0":{"type":"molecule","atoms":[{"label":"C","location":[0,0,0]},{"label":"C","location":[1,0,0]},{"label":"O","location":[${x},0,0]},{"label":"C","location":[1,1,0]},{"label":"C","location":[0,1,0]}],"bonds":[{"type":1,"atoms":[0,1]},{"type":1,"atoms":[1,2]},{"type":1,"atoms":[1,3]},{"type":1,"atoms":[3,4]}]}}`],
  ['cdjson', (x) => `{"m":[{"a":[{"x":0,"y":0},{"x":20,"y":0},{"x":${x},"y":0,"l":"O"},{"x":20,"y":20},{"x":0,"y":20}],"b":[{"b":0,"e":1},{"b":1,"e":2},{"b":1,"e":3},{"b":3,"e":4}]}],"s":[{"t":"Line","x1":0,"y1":40,"x2":${x},"y2":40,"a":"synthetic"}]}`],
];
const cdxml = (x: string) => `<?xml version="1.0"?><CDXML BondLength="14.4"><page id="1" BoundingBox="0 0 540 720"><fragment id="2"><n id="3" p="100 100"/><n id="4" p="${x} 100"/><b id="5" B="3" E="4"/></fragment><t id="6" p="${x} 50"><s>text</s></t><arrow id="7" Head3D="${x} 20 0" Tail3D="10 20 0" ArrowheadHead="Full" ArrowheadType="Solid"/><graphic id="8" GraphicType="Rectangle" BoundingBox="10 10 ${x} 40"/></page></CDXML>`;

/** Every place in a drawing. */
const places = (d: Pick<Doc, 'atoms' | 'captions' | 'arrows' | 'shapes'>): number[] => [
  ...[...d.atoms.values(), ...d.captions.values()].flatMap((a) => [a.x, a.y]),
  ...[...d.arrows.values()].flatMap((r) => [r.tail.x, r.tail.y, r.head.x, r.head.y]),
  ...[...d.shapes.values()].flatMap((s) => [s.x1, s.y1, s.x2, s.y2]),
];
const FAR = ['1e8', '-1e8', '1e20', '1e300'];

describe('the bonds that cross a very long bond', () => {
  it('are found without going over the page between its atoms', () => {
    const doc = new Doc();
    doc.bulk(() => {
      const [a, b, c, d] = [[0, 0], [30000, 0], [15000, -10], [15000, 10]].map(([x, y]) => doc.addAtom(x, y, 6).id);
      doc.addBond(a, b, 1);
      doc.addBond(c, d, 1);
    });
    const [long, across] = [...doc.bonds.values()];
    const looks = vi.spyOn((doc as unknown as { grid: Map<number, number[]> }).grid, 'get');
    expect(crossingBonds(doc, long).map((x) => x.id)).toEqual([across.id]);
    // (its atoms are 2,500 squares of the page apart: some six million squares in all)
    expect(looks.mock.calls.length).toBeLessThan(10_000);
  });

  it('are found the same way round a point near and far', () => {
    // (the same atoms, found round a point: a search over few squares, and one over many)
    const doc = new Doc();
    doc.bulk(() => { for (let i = 0; i < 40; i++) doc.addAtom(i * 40, (i % 7) * 30, 6); });
    for (const r of [100, 380, 400, 900, 5000]) {
      const want = [...doc.atoms.values()].filter((a) => Math.hypot(a.x - 600, a.y - 90) <= r).map((a) => a.id);
      expect(doc.atomsNear({ x: 600, y: 90 }, r).map((a) => a.id).sort((p, q) => p - q), `${r} points`).toEqual(want);
    }
  });
});

describe('a ChemDraw file with things extremely far from the page', () => {
  it('has them brought closer, and says so', () => {
    for (const x of FAR) {
      const { doc, stats } = readCdxml(cdxml(x));
      expect([doc.atoms.size, doc.captions.size, doc.arrows.size, doc.shapes.size], x).toEqual([2, 1, 1, 1]);
      expect(Math.max(...places(doc).map(Math.abs)), x).toBe(MOST);
      expect(chemDrawNotes(stats).join(' '), x).toMatch(/extremely far from the page/);
    }
    const near = readCdxml(cdxml('400'));
    expect(chemDrawNotes(near.stats)).toEqual([]);
    expect(Math.max(...places(near.doc))).toBe(400);
  });

  it('keeps the places in the file of what is not changed', () => {
    const { doc } = readCdxml(cdxml('1e20'));
    doc.edit('Move', () => { const a = [...doc.atoms.values()][0]; doc.updateAtom(a.id, { x: 120 }); });
    const saved = writeCdxml(doc);
    // (the structure moved is written again; the text, arrow and box are as they were)
    for (const kept of ['p="1e20 50"', 'Head3D="1e20 20 0"', 'BoundingBox="10 10 1e20 40"']) expect(saved).toContain(kept);
    expect(saved).toMatch(/p="120(\.0+)? 100/);
  });

  it('saves a text moved back to the page where it was moved to', () => {
    const { doc } = readCdxml(cdxml('-1e8'));
    const [c] = [...doc.captions.values()];
    // (looked at first: saving a drawing with something farther off than this would not end)
    expect(c.x).toBe(-MOST);
    doc.edit('Move', () => doc.updateCaption(c.id, { x: 300 }));
    const { doc: again, stats } = readCdxml(writeCdxml(doc));
    expect([...again.captions.values()][0].x).toBeCloseTo(300, 1);
    expect(stats.notes?.length ? chemDrawNotes(stats).join(' ') : 'extremely far').toMatch(/extremely far/);
  });

  it('draws a TLC plate and a spectrum no farther than that', () => {
    for (const x of FAR.filter((v) => !v.startsWith('-'))) {
      const { doc, stats } = readCdxml(`<?xml version="1.0"?><CDXML BondLength="14.4"><page id="1" BoundingBox="0 0 540 720"><tlcplate id="2" TopLeft="100 100" TopRight="${x} 100" BottomRight="${x} 300" BottomLeft="100 300" OriginFraction="0.1" SolventFrontFraction="0.1"/><spectrum id="3" BoundingBox="100 400 ${x} 500" XLow="0" XSpacing="1">1 2 3 2 1</spectrum></page></CDXML>`);
      expect(doc.shapes.size, x).toBe(2);
      // (a picture has a point of room, and half its line, round what it draws)
      expect(Math.max(...places(doc).map(Math.abs)), x).toBeLessThanOrEqual(MOST + 2);
      expect(chemDrawNotes(stats).join(' '), x).toMatch(/extremely far from the page/);
    }
  });
});

describe('a ChemDraw file with places that are not numbers', () => {
  it('puts nothing at a place that is none', () => {
    const { doc, stats } = readCdxml(cdxml('NaN'));
    expect(doc.captions.size).toBe(1);
    expect(places(doc).every(Number.isFinite)).toBe(true);
    // (an arrow whose end lacks one number takes the other end's; a box or curve without its place isn't drawn, and that is said)
    expect([...doc.arrows.values()].map((r) => [r.tail, r.head])).toEqual([[{ x: 10, y: 20 }, { x: 10, y: 20 }]]);
    expect(doc.shapes.size).toBe(0);
    expect(stats.skipped).toMatchObject({ graphic: 1 });
  });
});

describe('another chemistry file with an atom extremely far away', () => {
  for (const [format, file] of FILES) it(`${format}: has it brought closer, the rest as drawn, and says so`, () => {
    for (const x of FAR) {
      const scene = readScene(format, file(x))!, { doc } = sceneToDoc(scene, ACS_1996, null, { fromFile: true });
      expect(doc.atoms.size, x).toBe(5);
      expect(Math.max(...places(doc).map(Math.abs)), x).toBeLessThanOrEqual(MOST);
      const [c1, c2] = [...doc.atoms.values()];
      expect(Math.hypot(c1.x - c2.x, c1.y - c2.y), x).toBeCloseTo(ACS_1996.bondLength, 3);
      expect(queryNotes(scene).join(' '), x).toMatch(/extremely far from the page/);
    }
    const near = readScene(format, file(format === 'cdjson' ? '40' : '3'))!;
    sceneToDoc(near, ACS_1996, null, { fromFile: true });
    expect(queryNotes(near)).toEqual([]);
  });

  /** The four carbons' places from the first's, on a scale of the first two's distance. */
  const shape = (atoms: { x: number; y: number }[]) => {
    const [o, a] = atoms, l = Math.hypot(a.x - o.x, a.y - o.y);
    return [0, 1, 3, 4].flatMap((i) => [Math.abs(atoms[i].x - o.x) / l, Math.abs(atoms[i].y - o.y) / l]).map((v) => +v.toFixed(3));
  };
  const SQUARE = [0, 0, 1, 0, 1, 1, 0, 1];

  it('keeps the shape of the rest, on the page, wherever the file has it', () => {
    // (the whole structure far from the file's own origin, as well as one atom far from it)
    const cml = FILES.find(([f]) => f === 'cml')![1]('1e20').replace(/([xy]2)="(0|1\.5)"/g, (_, k: string, v: string) => `${k}="${200000 + Number(v)}"`);
    const { doc } = sceneToDoc(readScene('cml', cml)!, ACS_1996, { w: 540, h: 720 }, { fromFile: true });
    const atoms = [...doc.atoms.values()];
    expect(shape(atoms)).toEqual(SQUARE);
    for (const i of [0, 1, 3, 4]) expect(atoms[i].x > 0 && atoms[i].x < 540 && atoms[i].y > 0 && atoms[i].y < 720).toBe(true);
    expect(Math.max(...places(doc).map(Math.abs))).toBeLessThanOrEqual(MOST);
    expect(shape(readCml(cml)!.atoms)).toEqual(SQUARE);
  });

  it('is brought closer in a Chem4Word structure and a pasted molfile too', () => {
    for (const x of ['1e20', '1e300']) {
      const c = readCml(FILES.find(([f]) => f === 'cml')![1](x))!;
      // (sized to a drawing's bonds when it is pasted: ten times as large here)
      expect(Math.max(...c.atoms.map((a) => Math.abs(a.x))) * (ACS_1996.bondLength / 1.5), x).toBeLessThanOrEqual(MOST);
      expect(shape(c.atoms), x).toEqual(SQUARE);
      const doc = new Doc();
      const query: QueryCounts = {};
      doc.bulk(() => { addMolfile(doc, V3(x), 100, 100, { query }); });
      expect(places(doc).every((v) => Math.abs(v) <= MOST), x).toBe(true);
      expect(shape([...doc.atoms.values()]), x).toEqual(SQUARE);
      expect(queryNotes(query).join(' '), x).toMatch(/extremely far from the page/);
      // (one with no bond to the rest says nothing of its size either)
      const apart = new Doc();
      apart.bulk(() => { addMolfile(apart, V3(x).replace('COUNTS 5 4', 'COUNTS 5 3').replace('M  V30 2 1 2 3\n', ''), 100, 100); });
      expect(places(apart).every((v) => Math.abs(v) <= MOST), x).toBe(true);
      expect(shape([...apart.atoms.values()]), x).toEqual(SQUARE);
    }
  });
});
