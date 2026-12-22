// @vitest-environment jsdom
// Two structure readings that went wrong on ordinary drawings: nested repeat brackets of uneven
// height, paired by where they sit instead of with the half each was drawn with, and an axis whose
// only wedge lies along it, which gave no Ra or Sa.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Shape } from '../src/model';
import { bracketsAround } from '../src/objects';
import { labelBrackets, pairsOf, repeatGroups, expandNumbered } from '../src/chem/polymer';
import { toMolfile } from '../src/chem/molfile';
import { axialTags } from '../src/chem/axial';
import { pour } from '../src/chem/resonance-draw';
import { readScene, sceneToDoc, writeSdfFile } from '../src/io/chem-formats';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { ACS_1996 } from '../src/style';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

const smiles = (mb: string): string => {
  const m = RDKit.get_mol(mb);
  try { return m.get_smiles() as string; } finally { m.delete(); }
};
/** The SMILES of the drawing with its numbered groups drawn out. */
function drawnOut(doc: Doc): string {
  const x = expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc))!;
  expect(x.left).toEqual([]);
  return smiles(toMolfile(x.doc, x.ids).molblock);
}

/**
 * CH3-[O-[CH2]2-CH2]3-CH3, each pair as the bracket tool draws it, with the outer brackets resized
 * by hand: the opening one reaches further up, the closing one is shorter and reaches further down.
 */
function nested(): { doc: Doc; outer: number[]; inner: number[] } {
  const doc = new Doc();
  const outer: number[] = [], inner: number[] = [];
  doc.edit('d', () => {
    const a = [0, 1, 2, 3, 4].map((i) => doc.addAtom(100 + i * 20, 100, i === 1 ? 8 : 6));
    for (let i = 0; i < 4; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
    const put = (x1: number, x2: number, left: [number, number], right: [number, number], bracketPair: number, repeat: string, out: number[]) => {
      const [l, r] = bracketsAround({ x1, y1: 90, x2, y2: 110 }, 'square');
      const from = (s: Omit<Shape, 'id'>, [top, bottom]: [number, number]) => ({ ...s, y1: s.y1 < 100 ? top : bottom, y2: s.y2 < 100 ? top : bottom, bracketPair });
      out.push(doc.addShape(from(l, left)).id, doc.addShape({ ...from(r, right), repeat }).id);
    };
    put(110, 170, [80, 116], [99, 125], 1, '3', outer);
    put(130, 150, [88, 112], [88, 112], 2, '2', inner);
  });
  return { doc, outer, inner };
}

/** CH3-[O-[CH2]2-CH2]3-CH3 in full: CH3, three times O-CH2-CH2-CH2, CH3 (no source needed: the repeat groups counted out). */
const WHOLE = 'COCCCOCCCOCCCC';

describe('nested repeat brackets of uneven height', () => {
  it('pair with the half they were drawn with, so the formula is right', () => {
    const { doc, outer, inner } = nested();
    expect(drawnOut(doc)).toBe(smiles(WHOLE));
    const pairs = pairsOf(doc, [...doc.shapes.values()]).map((p) => p.map((s) => s.id).sort((x, y) => x - y));
    expect(pairs).toEqual([outer, inner]);
  });

  it('a bracket drawn on its own does not pair with one that has its other half', () => {
    const { doc, outer, inner } = nested();
    doc.edit('x', () => { for (const id of outer) doc.updateShape(id, { bracketPair: undefined }); });
    expect(repeatGroups(doc).map((g) => [g.label.id, g.other.id])).toEqual([[outer[1], outer[0]], [inner[1], inner[0]]]);
  });

  // no source needed: the repeat groups counted out
  it('a pair split by single brackets added inside it is two groups', () => {
    // CH3-[O-CH2-CH2]3-CH3, then ] after O and [ before the last CH2, one at a time: CH3-[O]2-CH2-[CH2]3-CH3
    const doc = new Doc(), ids: number[] = [];
    doc.edit('d', () => {
      const a = [0, 1, 2, 3, 4].map((i) => doc.addAtom(100 + i * 20, 100, i === 1 ? 8 : 6));
      for (let i = 0; i < 4; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      const [l, r] = bracketsAround({ x1: 110, y1: 90, x2: 170, y2: 110 }, 'square');
      ids.push(doc.addShape({ ...l, bracketPair: 1 }).id, doc.addShape({ ...r, bracketPair: 1, repeat: '3' }).id);
    });
    const formula = () => { const x = expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc))!; return [...x.doc.atoms.values()].map((a) => a.z).sort().join(); };
    const c = (carbons: number, oxygens: number) => [...Array(carbons).fill(6), ...Array(oxygens).fill(8)].join();
    expect(formula()).toBe(c(8, 3));
    const [open, close] = bracketsAround({ x1: 150, y1: 90, x2: 130, y2: 110 }, 'square');
    doc.edit(']', () => { ids.push(doc.addShape({ ...close }).id); });
    // (half done, the pair is still the pair)
    expect(formula()).toBe(c(8, 3));
    doc.edit('[', () => { ids.push(doc.addShape({ ...open }).id); });
    doc.edit('2', () => { labelBrackets(doc, [ids[2]], '2'); });
    expect(repeatGroups(doc).map((g) => [g.text, g.inner.length])).toEqual([['3', 1], ['2', 1]]);
    expect(formula()).toBe(c(6, 2));
    // (and a whole pair drawn inside with single brackets splits nothing)
    const whole = nested();
    whole.doc.edit('x', () => { for (const id of whole.inner) whole.doc.updateShape(id, { bracketPair: undefined }); });
    expect(drawnOut(whole.doc)).toBe(smiles(WHOLE));
  });

  it('pair by position when the other half is gone, or was turned away', () => {
    const draw = (change: (doc: Doc, ids: number[]) => void, of = 0) => {
      const doc = new Doc();
      let ids: number[] = [];
      doc.edit('d', () => {
        const [l, r] = bracketsAround({ x1: 0, y1: 0, x2: 40, y2: 30 }, 'square');
        const [, r2] = bracketsAround({ x1: 0, y1: 0, x2: 80, y2: 30 }, 'square');
        ids = [doc.addShape({ ...l, bracketPair: 1 }).id, doc.addShape({ ...r, bracketPair: 1 }).id, doc.addShape(r2).id];
        change(doc, ids);
      });
      return pairsOf(doc, [doc.shapes.get(ids[of])!]).map((p) => p.map((s) => s.id).sort((x, y) => x - y)).map((p) => p.map((id) => ids.indexOf(id)));
    };
    expect(draw(() => {})).toEqual([[0, 1]]);
    expect(draw((doc, ids) => doc.removeShape(ids[1]))).toEqual([[0, 2]]);
    expect(draw((doc, ids) => {
      const s = doc.shapes.get(ids[1])!;
      doc.updateShape(s.id, { x1: s.x2, y1: s.y2, x2: s.x1, y2: s.y1 });
    }, 2)).toEqual([[1, 2]]);
  });

  it('pair by position when one half was moved to another chain', () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('d', () => {
      for (const y of [100, 300]) {
        const a = [0, 1, 2, 3].map((i) => doc.addAtom(100 + i * 20, y));
        for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      }
      const [l, r] = bracketsAround({ x1: 110, y1: 90, x2: 150, y2: 110 }, 'square');
      const low = (s: Omit<Shape, 'id'>) => ({ ...s, y1: s.y1 + 200, y2: s.y2 + 200 });
      ids = [doc.addShape({ ...l, bracketPair: 1 }).id, doc.addShape({ ...low(r), bracketPair: 1, repeat: '3' }).id, doc.addShape(low(l)).id];
    });
    expect(repeatGroups(doc).map((g) => [g.label.id, g.other.id, g.inner.length])).toEqual([[ids[1], ids[2], 2]]);
  });

  it('stay right in a copy made by the resonance commands, and in the structure copied', () => {
    const { doc } = nested();
    doc.edit('copy', () => {
      const made = pour(doc, nested().doc);
      for (const id of made.atoms.values()) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { x: a.x + 100 }); }
      for (const id of made.shapes) { const s = doc.shapes.get(id)!; doc.updateShape(id, { x1: s.x1 + 100, x2: s.x2 + 100 }); }
    });
    expect(repeatGroups(doc).map((g) => [g.text, g.inner.length])).toEqual([['3', 3], ['2', 1], ['3', 3], ['2', 1]]);
  });

  it('stay right read from an SD file', () => {
    const { doc } = nested();
    // (lettered, as a polymer: a numbered group is drawn out in the file)
    doc.edit('letters', () => { for (const s of doc.shapes.values()) if (s.repeat) doc.updateShape(s.id, { repeat: s.repeat === '3' ? 'n' : 'm' }); });
    const read = sceneToDoc(readScene('sdf', writeSdfFile(doc).text)!, ACS_1996, null, { fromFile: true }).doc;
    expect(repeatGroups(read).map((g) => [g.text, g.inner.length]).sort()).toEqual([['m', 1], ['n', 3]]);
  });

  it('stay right read from a CDXML file that has only the repeat groups to say which brackets are a pair', () => {
    const xml = writeCdxml(nested().doc);
    const plain = xml.replace(/<objecttag[^>]*bracket pair[^>]*\/>/g, '');
    expect(plain.length).toBeLessThan(xml.length);
    const read = readCdxml(plain).doc;
    expect(drawnOut(read)).toBe(smiles(WHOLE));
    expect(writeCdxml(read)).toBe(plain);
    // (its labels taken off, so with no repeat group to say it: the brackets are still pairs once saved)
    read.edit('labels off', () => { for (const s of read.shapes.values()) if (s.repeat) read.updateShape(s.id, { repeat: undefined }); });
    const numbers = [...readCdxml(writeCdxml(read)).doc.shapes.values()].map((s) => s.bracketPair);
    expect(numbers.every((n) => n !== undefined) && new Set(numbers).size).toBe(2);
  });

  it('a label typed on one half of the outer pair leaves the inner pair\'s label', () => {
    const { doc, outer, inner } = nested();
    doc.edit('Label', () => labelBrackets(doc, [outer[0]], '4'));
    expect(doc.shapes.get(outer[1])!.repeat ?? doc.shapes.get(outer[0])!.repeat).toBe('4');
    expect(doc.shapes.get(inner[1])!.repeat).toBe('2');
  });
});

describe('a wedge along a chiral axis', () => {
  type A = [string, number, number];
  type B = [number, number, number, number?];
  const mol = (atoms: A[], bonds: B[]): string => {
    const f = (v: number) => v.toFixed(4).padStart(10), i3 = (v: number) => String(v).padStart(3);
    return ['t', '  test', '', `${i3(atoms.length)}${i3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`,
      ...atoms.map(([s, x, y]) => `${f(x)}${f(y)}${f(0)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
      ...bonds.map(([a, b, o, st]) => `${i3(a)}${i3(b)}${i3(o)}${i3(st ?? 0)}`), 'M  END', ''].join('\n');
  };
  const turn = (atoms: A[], deg: number): A[] => {
    const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
    return atoms.map(([e, x, y]) => [e, x * c - y * s, x * s + y * c]);
  };
  const labels = (atoms: A[], bonds: B[]): string[] => {
    const t = axialTags(mol(atoms, bonds));
    return [...t.bonds.map((b) => b[2]), ...t.atoms.map((a) => a[1])];
  };
  const TURNS = Array.from({ length: 24 }, (_, k) => k * 15);

  // 1-chloro-4-ethylidenecyclohexane, Cl straight out from the ring, along the C=C axis (x). By hand, by
  // the axial chirality rule (IUPAC 2013 Recommendations, P-92.1.2.1.2 and P-93.5.1.1): the near end's CH3 (1)
  // is up the page and its H (2) down; the wedged Cl (3) is toward the reader and its H (4) away. With
  // 1 = (-1,1,0), 2 = (-1,-1,0), 3 = (1,0,1), 4 = (1,0,-1), (1-4)·((2-4)×(3-4)) = +8: 1, 2, 3 run
  // counterclockwise seen from the side away from 4, so Sa.
  const ring = Array.from({ length: 6 }, (_, k): A => ['C', Math.cos(Math.PI + (k * Math.PI) / 3), Math.sin(Math.PI + (k * Math.PI) / 3)]);
  const cyclo: A[] = [...ring, ['C', -2, 0], ['C', -2.5, 0.87], ['Cl', 2, 0]];
  const bonds = (wedge: number): B[] => [[1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [5, 6, 1], [6, 1, 1], [1, 7, 2], [7, 8, 1], [4, 9, 1, wedge]];

  it('shows Ra or Sa for an alkylidenecyclohexane, the same at every turn of the drawing', () => {
    for (const deg of TURNS) {
      expect(labels(turn(cyclo, deg), bonds(1)), `wedge at ${deg}°`).toEqual(['Sa']);
      expect(labels(turn(cyclo, deg), bonds(6)), `hash at ${deg}°`).toEqual(['Ra']);
      expect(labels(turn(cyclo, deg), bonds(0)), `flat at ${deg}°`).toEqual([]);
    }
  });

  it('shows it for an allene, the same as with the wedge drawn at an angle', () => {
    // 1,3-dichloroallene, the wedged Cl straight on from the double bonds, or bent off either way
    for (const deg of TURNS) for (const y of [0, 0.87, -0.87]) {
      const atoms: A[] = [['C', 0, 0], ['C', 1, 0], ['C', 2, 0], ['Cl', -0.5, 0.87], ['Cl', 2.7, y]];
      const b = (w: number): B[] => [[1, 2, 2], [2, 3, 2], [1, 4, 1], [3, 5, 1, w]];
      expect(labels(turn(atoms, deg), b(1)), `wedge at ${deg}°`).toEqual(['Sa']);
      expect(labels(turn(atoms, deg), b(6)), `hash at ${deg}°`).toEqual(['Ra']);
    }
  });

  it('shows none when the flat end is drawn in line too, or the wedges on the two ends disagree', () => {
    const b = (w1: number, w2: number): B[] => [[1, 2, 2], [2, 3, 2], [1, 4, 1, w1], [3, 5, 1, w2]];
    const line: A[] = [['C', 0, 0], ['C', 1, 0], ['C', 2, 0], ['Cl', -0.7, 0], ['Cl', 2.7, 0]];
    const bent: A[] = [...line.slice(0, 3), ['Cl', -0.5, 0.87], ['Cl', 2.7, 0]];
    for (const deg of [...TURNS, 7.4, 33.3, 101.7]) {
      expect(labels(turn(line, deg), b(0, 1)), `in line at ${deg}°`).toEqual([]);
      expect(labels(turn(bent, deg), b(1, 0)), `flat end in line at ${deg}°`).toEqual([]);
      expect(labels(turn(bent, deg), b(1, 1)), `two wedges at ${deg}°`).toEqual([]);
    }
  });
});
