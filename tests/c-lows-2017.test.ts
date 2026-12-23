// @vitest-environment jsdom
//
// Small faults left from earlier changes (coordinators #2017, #1962, #2087 and #2127): marks on structures that nearly touch and on
// atoms loose in a ring, pinBH in Expand Label, labels tied to structures that are joined and cut, and thought bubbles from ChemDraw.
import { describe, expect, it } from 'vitest';
import { Doc, type Atom } from '../src/model';
import { StructureChecks } from '../src/chem/warnings';
import { atomLabelGraph } from '../src/chem/labels';
import { attachedAtoms, attachWhereItIs, refitAttached } from '../src/editor/attached';
import { POINTS } from '../src/editor/arrange';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';

const L = new Doc().style.bondLength;
const NEAR = /very close to another structure/, LOOSE = /inside a ring and not joined/;
/** The atoms with either mark, each with its kind. */
const marks = (c: StructureChecks) => {
  c.update();
  return [...c.atoms].flatMap(([id, t]) => t.filter((x) => NEAR.test(x) || LOOSE.test(x)).map((x) => `${id} ${NEAR.test(x) ? 'near' : 'loose'}`)).sort();
};
const fresh = (doc: Doc) => marks(new StructureChecks(doc));
/** A row of `n` carbons, joined, from (x, y). */
const row = (doc: Doc, n: number, x: number, y: number): number[] => {
  const ids = Array.from({ length: n }, (_, k) => doc.addAtom(x + k * L, y).id);
  for (let k = 1; k < n; k++) doc.addBond(ids[k - 1], ids[k]);
  return ids;
};
const ring = (doc: Doc, n: number, x: number, y: number, size = 1): number[] => {
  const R = (size * L) / (2 * Math.sin(Math.PI / n));
  const ids = Array.from({ length: n }, (_, k) => doc.addAtom(x + R * Math.cos((2 * Math.PI * k) / n), y + R * Math.sin((2 * Math.PI * k) / n)).id);
  ids.forEach((id, k) => doc.addBond(id, ids[(k + 1) % n]));
  return ids;
};

describe('marks after a bond is drawn or deleted in a large structure', () => {
  it('go from structures joined at their far end, and come back when they are cut', () => {
    const doc = new Doc();
    let a: number[] = [], b: number[] = [];
    // (two rows of 400, 0.6 of a bond apart)
    doc.edit('Rows', () => { a = row(doc, 400, 0, 0); b = row(doc, 400, 0, 0.6 * L); });
    const checks = new StructureChecks(doc);
    expect(marks(checks)).toHaveLength(800);
    let bond = 0;
    doc.edit('Join', () => { bond = doc.addBond(a[399], b[399]).id; });
    expect(marks(checks)).toEqual([]);
    doc.edit('Cut', () => doc.removeBond(bond));
    expect(marks(checks)).toHaveLength(800);
  });
  it('are those of a drawing checked anew, over many edits', () => {
    let seed = 5;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648) % n);
    const doc = new Doc();
    doc.edit('Drawing', () => { for (let k = 0; k < 5; k++) row(doc, 90, 0, k * 0.7 * L); for (let k = 0; k < 6; k++) { ring(doc, 6, k * 5 * L, -5 * L, 1 + (k % 3)); doc.addAtom(k * 5 * L + 2, -5 * L + 1, 7); } });
    const checks = new StructureChecks(doc);
    checks.update();
    let changed = 0, last = '';
    for (let k = 0; k < 120; k++) {
      const bonds = [...doc.bonds.keys()], atoms = [...doc.atoms.keys()];
      doc.edit('Change', () => {
        if (k % 2) doc.removeBond(bonds[rnd(bonds.length)]);
        else {
          const p = doc.atoms.get(atoms[rnd(atoms.length)])!, q = doc.atomsNear(p, 1.1 * L).find((o: Atom) => o.id !== p.id && !doc.bondBetween(p.id, o.id));
          if (q) doc.addBond(p.id, q.id);
        }
      });
      const now = marks(checks);
      expect(now, `edit ${k}`).toEqual(fresh(doc));
      if (now.join() !== last) changed++;
      last = now.join();
    }
    expect(changed).toBeGreaterThan(20);
  }, 30_000);
  it('are on both ends or on neither where one structure is drawn smaller', () => {
    const doc = new Doc();
    doc.edit('Two', () => { const [, b] = row(doc, 2, 0, 0), c = row(doc, 2, 1.6 * L, 0); for (const id of c) doc.updateAtom(id, { s: 0.5 }); expect(b).toBeGreaterThan(0); });
    expect(fresh(doc)).toEqual([]);
  });
});

describe('an atom loose in a ring', () => {
  const drawn = (change: (doc: Doc, ids: number[], n: Atom) => void, size = 1) => {
    const doc = new Doc();
    doc.edit('Ring', () => { const ids = ring(doc, 6, 0, 0, size); change(doc, ids, doc.addAtom(0, 0, 7)); });
    return fresh(doc).map((m) => m.split(' ')[1]);
  };
  it('is marked beside a colored substituent, not in a colored ring', () => {
    expect(drawn((doc, ids) => doc.updateBond(doc.addBond(ids[0], doc.addAtom(3 * L, 0).id).id, { color: '#cc0000' }))).toEqual(['loose']);
    expect(drawn((doc, ids) => doc.updateBond(doc.bondBetween(ids[0], ids[1])!.id, { color: '#cc0000' }))).toEqual([]);
  });
  it('is marked in a ring drawn two or three times as large', () => {
    for (const size of [1, 2, 3]) expect(drawn(() => undefined, size), `${size}`).toEqual(['loose']);
  });
  it('is not marked well in front of the ring or behind it', () => {
    const at = (depth: number) => drawn((doc, ids, n) => { for (const id of ids) doc.updateAtom(id, { depth: 0 }); doc.updateAtom(n.id, { depth }); });
    expect(at(2 * L)).toEqual([]);
    expect(at(-2 * L)).toEqual([]);
    expect(at(0.2 * L)).toEqual(['loose']);
  });
});

describe('pinBH and its like', () => {
  /** How many rings a label's structure has. */
  const rings = (label: string, bonds: number) => { const g = atomLabelGraph({ label } as Atom, bonds)!; return g.bonds.length - g.atoms.length + 1; };
  it('have the ring of the boronate closed', () => {
    // no source needed: the diol's name first is the same compound as with the boron first (HBpin, HBcat)
    for (const [label, as] of [['pinBH', 'HBpin'], ['catBH', 'HBcat'], ['pinB', 'Bpin'], ['(pin)BH', 'HBpin']]) expect(rings(label, 0), label).toBe(rings(as, 0));
    for (const label of ['pinBCl', 'pinBOH', 'pinBMe']) expect([rings(label, 0), rings(label, 1)], label).toEqual([1, 1]);
    // (its two ends, not closed on anything but boron)
    expect(rings('pinH2', 0)).toBe(0);
  });
});

describe('a label tied to a structure that is joined to another and cut', () => {
  it('stays with the larger piece', () => {
    const doc = new Doc();
    let a: number[] = [], b: number[] = [], c = 0, bond = 0;
    doc.edit('Draw', () => { a = row(doc, 5, 0, 0); b = row(doc, 9, 5 * L, 0); c = doc.addCaption({ x: L, y: 2 * L, runs: [{ text: '1' }] } as never).id; });
    doc.edit('Tie', () => doc.updateCaption(c, { attach: attachWhereItIs(doc, doc.captions.get(c)!, new Set(a), POINTS, 'label' as never)! }));
    doc.edit('Join', () => { bond = doc.addBond(a[4], b[0]).id; refitAttached(doc, new Map([[`b${bond}`, null]]), POINTS); });
    const place = { x: doc.captions.get(c)!.x, y: doc.captions.get(c)!.y };
    expect(place).toEqual({ x: L, y: 2 * L });
    const was = new Map<string, never>([[`a${a[2]}`, doc.atoms.get(a[2]) as never], [`b${bond}`, doc.bonds.get(bond) as never]]);
    doc.edit('Cut', () => { doc.removeBond(bond); doc.removeAtom(a[2]); refitAttached(doc, was, POINTS); });
    expect([...attachedAtoms(doc, doc.captions.get(c)!.attach!)].sort()).toEqual([...b].sort());
  });
});

describe('a filled thought bubble from ChemDraw', () => {
  it('has no outline again once that was deleted there', () => {
    const doc = new Doc();
    doc.edit('Draw', () => doc.addShape({ kind: 'geo', geo: 'calloutThought', x1: 100, y1: 100, x2: 200, y2: 160, filled: true, fillColor: '#ff0000' } as never));
    const dom = new DOMParser().parseFromString(writeCdxml(doc), 'text/xml');
    const lines = [...dom.getElementsByTagName('curve')].filter((c) => !c.getAttribute('FillType'));
    expect(lines).toHaveLength(3);
    const read = () => [...readCdxml(new XMLSerializer().serializeToString(dom)).doc.shapes.values()];
    expect(read().map((s) => s.geo)).toEqual(['calloutThought']);
    lines[0].remove();
    const back = read();
    expect(back.filter((s) => s.geo === 'calloutThought')).toEqual([]);
    // (its three fills and the outlines of its two small circles)
    expect(back.map((s) => !!s.filled).sort()).toEqual([false, false, true, true, true]);
  });
});
