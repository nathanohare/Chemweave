// @vitest-environment jsdom
// Bonds between two atom labels in a structure rotated in 3-D: the labels are moved apart just enough
// for the bond to show, and the structure's place in space is kept, so it always turns back to its shape.
import { afterEach, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { bondRoomPrefs } from '../src/chem/bond-room';
import { spaceOf } from '../src/chem/atom-place';
import { followOrbitals } from '../src/chem/orbital-follow';
import { putPi } from '../src/chem/pi-orbitals';
import { piSystems, type PiSystem } from '../src/chem/pi-system';
import { atomNormal, outOfFrame } from '../src/chem/atom-frame';
import { IDENT, anglesTurn, apply, type M3 } from '../src/chem/perspective';
import { placeView } from '../src/chem/place3d';
import { flatten, prepareTurn, sheetTurn, structuresOf } from '../src/editor/perspective';
import { transform, snapshot } from '../src/editor/arrange';
import { toMolfile } from '../src/chem/molfile';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { ACS_1996 } from '../src/style';

afterEach(() => { bondRoomPrefs.on = true; });

const L = ACS_1996.bondLength;
type At = [z: number, x: number, y: number, more?: object];
/** A drawing from its atoms (places in bond lengths) and bonds. */
function draw(atoms: At[], bonds: [number, number, (1 | 2)?][]): Doc {
  const doc = new Doc();
  doc.style = { ...ACS_1996 };
  doc.edit('Build', () => {
    const ids = atoms.map(([z, x, y, more]) => doc.addAtom(100 + x * L, 100 + y * L, z, more).id);
    for (const [a, b, order] of bonds) doc.addBond(ids[a], ids[b], order ?? 1);
  });
  return doc;
}
const H = Math.sqrt(3) / 2;
/** Nitrobenzene: the ring, then N, =O and O−. */
const nitro = () => draw(
  [[6, 0, -1], [6, H, -0.5], [6, H, 0.5], [6, 0, 1], [6, -H, 0.5], [6, -H, -0.5], [7, 2 * H, 1, { charge: 1 }], [8, 3 * H, 0.5], [8, 2 * H, 2, { charge: -1 }]],
  [[0, 1, 2], [1, 2], [2, 3, 2], [3, 4], [4, 5, 2], [5, 0], [2, 6], [6, 7, 2], [6, 8]]);
/** An E azo compound, a carbon on each N. */
const azo = (cis = false) => draw([[6, -0.5, -H], [7, 0, 0], [7, 1, 0], [6, 1.5, cis ? -H : H]], [[0, 1], [1, 2, 2], [2, 3]]);

const ids = (doc: Doc) => [...doc.atoms.keys()];
const places = (doc: Doc) => [...doc.atoms.values()].map((a) => [a.x, a.y]);
const space = (doc: Doc) => [...doc.atoms.values()].map(spaceOf);
const near = (a: number[][], b: number[][], digits = 6) => a.forEach((p, i) => p.forEach((v, k) => expect(v).toBeCloseTo(b[i][k], digits)));
const turn = (doc: Doc, R: M3) => { const t = sheetTurn(doc, ids(doc)); doc.edit('Turn', () => { t.apply(doc, R, true); }); return t; };
const apartOf = (doc: Doc, i: number, j: number) => { const [a, b] = [ids(doc)[i], ids(doc)[j]].map((id) => doc.atoms.get(id)!); return Math.hypot(a.x - b.x, a.y - b.y); };
/** The transpose: the turn that undoes R. */
const back = (R: M3) => [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]] as unknown as M3;
const TILT = anglesTurn(-68, 0, 15);

describe('room for a bond between two labels', () => {
  it('moves the O atoms of a tilted nitro group out along their bonds, and nothing else', () => {
    const doc = nitro(), plain = nitro();
    turn(doc, TILT);
    bondRoomPrefs.on = false;
    turn(plain, TILT);
    expect([...plain.atoms.values()].every((a) => !a.nudge)).toBe(true);
    near(space(doc), space(plain));
    near(places(doc).slice(0, 7), places(plain).slice(0, 7));
    for (const o of [7, 8]) {
      expect(apartOf(doc, 6, o)).toBeGreaterThan(apartOf(plain, 6, o) + (o === 8 ? 5 : 0.1));
      expect(apartOf(doc, 6, o)).toBeLessThanOrEqual(L + 1e-6);
      const way = (d: Doc) => { const [n, q] = [6, o].map((i) => d.atoms.get(ids(d)[i])!); return Math.atan2(q.y - n.y, q.x - n.x); };
      expect(way(doc)).toBeCloseTo(way(plain), 6);
    }
  });

  it('never changes a structure facing the reader', () => {
    const doc = nitro(), was = places(doc);
    turn(doc, IDENT);
    near(places(doc), was);
    turn(doc, anglesTurn(0, 0, 37));
    expect([...doc.atoms.values()].some((a) => a.nudge)).toBe(false);
  });

  it('turns back to the flat drawing it was, over many turns', () => {
    const doc = nitro(), was = places(doc);
    for (const R of [TILT, anglesTurn(40, 65, 10), anglesTurn(-20, 80, -50)]) { turn(doc, R); turn(doc, back(R)); }
    near(places(doc), was, 4);
    expect([...doc.atoms.values()].some((a) => a.nudge)).toBe(false);
  });

  it('atoms never jump while a structure is turned', () => {
    const doc = nitro(), t = sheetTurn(doc, ids(doc));
    let last: number[][] | null = null;
    doc.begin('Turn');
    for (let deg = 0; deg <= 360; deg++) {
      t.apply(doc, anglesTurn(deg, 0.6 * deg, 0));
      const now = places(doc);
      // (a degree moves an atom three bond lengths from the middle by about 1 pt)
      if (last) now.forEach((p, i) => expect(Math.hypot(p[0] - last![i][0], p[1] - last![i][1])).toBeLessThan(0.2 * L));
      last = now;
    }
    doc.commit();
  });

  it('is undone with the turn, in one step', () => {
    const doc = nitro(), was = JSON.stringify([...doc.atoms.values()]);
    turn(doc, TILT);
    doc.undo();
    expect(JSON.stringify([...doc.atoms.values()])).toBe(was);
  });

  it('a CDXML file keeps where atoms are drawn and where they are in space', () => {
    const doc = nitro(), was = places(doc);
    turn(doc, TILT);
    const got = readCdxml(writeCdxml(doc)).doc;
    near(places(got), places(doc), 1);
    near(space(got), space(doc), 1);
    turn(got, back(TILT));
    // (the file's places are to 0.01 pt; the structure turns about its own middle)
    const mid = (p: number[][]) => [0, 1].map((k) => p.reduce((s, q) => s + q[k], 0) / p.length);
    const now = places(got), m = mid(now), m0 = mid(was);
    near(now.map((p) => [p[0] - m[0], p[1] - m[1]]), was.map((p) => [p[0] - m0[0], p[1] - m0[1]]), 1);
  });

  it('follows a rotation and a flip in the page', () => {
    for (const mirror of [false, true]) {
      const doc = nitro();
      turn(doc, TILT);
      const f = mirror ? (p: { x: number; y: number }) => ({ x: 200 - p.x, y: p.y }) : (p: { x: number; y: number }) => ({ x: 200 - p.y, y: p.x });
      const want = space(doc).map(([x, y, z]) => { const p = f({ x, y }); return [p.x, p.y, z]; });
      const sel = { atoms: new Set(ids(doc)), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
      doc.edit('Turn', () => transform(doc, snapshot(doc, sel), f, mirror));
      near(space(doc), want);
    }
  });

  it('keeps E and Z, and the plane an orbital is drawn square to', () => {
    for (const cis of [false, true]) for (let x = -80; x <= 80; x += 20) for (let y = -80; y <= 80; y += 20) {
      const doc = azo(cis), plain = azo(cis), R = anglesTurn(x, y, 20);
      turn(doc, R);
      bondRoomPrefs.on = false;
      turn(plain, R);
      bondRoomPrefs.on = true;
      const [, n1, n2] = ids(doc);
      const want = apply(R, [0, 0, 1]);
      for (const n of [n1, n2]) { const got = atomNormal(doc, n)!; expect(Math.abs(got[0] * want[0] + got[1] * want[1] + got[2] * want[2])).toBeCloseTo(1, 6); }
      const side = (d: Doc) => {
        const [a, b, c, e] = toMolfile(d, ids(d)).molblock.split('\n').slice(4, 8).map((l) => [Number(l.slice(0, 10)), Number(l.slice(10, 20))]);
        const s = (p: number[]) => Math.sign((c[0] - b[0]) * (p[1] - b[1]) - (c[1] - b[1]) * (p[0] - b[0]));
        return s(a) * s(e);
      };
      expect(side(doc)).toBe(side(plain));
      expect(side(doc)).toBe(cis ? 1 : -1);
    }
  });

  it('orbitals stay on their atoms and keep their directions', () => {
    const lobes = (on: boolean) => {
      const doc = nitro();
      doc.edit('π', () => { putPi(doc, (piSystems(doc, ids(doc)) as PiSystem[])[0], { look: 'shaded', size: 12, level: 0 }); });
      bondRoomPrefs.on = on;
      turn(doc, TILT);
      doc.edit('Follow', () => followOrbitals(doc));
      return [...doc.shapes.values()].filter((s) => s.pin?.on === 'atom').map((s) => {
        const a = doc.atoms.get(s.pin!.ref[0])!, way = outOfFrame(doc, s.pin!, s.pin!.dir3!)!;
        return { from: [(s.x1 + s.x2) / 2 - a.x, (s.y1 + s.y2) / 2 - a.y], way };
      });
    };
    const got = lobes(true), want = lobes(false);
    expect(got.length).toBeGreaterThan(0);
    expect(got.length).toBe(want.length);
    // (a lobe may start a little further out or in where a label or its charge is laid out another way)
    got.forEach((g, i) => { near([g.way], [want[i].way], 4); expect(Math.hypot(g.from[0] - want[i].from[0], g.from[1] - want[i].from[1])).toBeLessThan(0.35 * L); });
  });

  it('leaves a bond in a ring alone, and moves the smaller side of one in a chain whole', () => {
    // pyrazolidine's N–N bond is in its ring
    const ring = draw([[7, 0, 0], [7, 1, 0], [6, 1.31, 0.95], [6, 0.5, 1.54], [6, -0.31, 0.95]], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0]]);
    turn(ring, anglesTurn(0, 60, 0));
    expect([...ring.atoms.values()].some((a) => a.nudge)).toBe(false);
    // propyl–NH–O–CH3: the O and its CH3 move together
    const chain = draw([[6, -2, 0], [6, -1.5, -H], [6, -0.5, -H], [7, 0, 0], [8, 1, 0], [6, 1.5, -H]], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]]);
    turn(chain, anglesTurn(0, 60, 0));
    const [, , , n, o, me] = [...chain.atoms.values()];
    expect(n.nudge).toBeUndefined();
    expect(o.nudge!.dx).toBeGreaterThan(1);
    expect(me.nudge).toEqual(o.nudge);
  });

  it('Flatten keeps the picture and forgets the place in space', () => {
    const doc = nitro();
    turn(doc, TILT);
    const was = places(doc);
    doc.edit('Flatten', () => { flatten(doc, ids(doc)); });
    near(places(doc), was);
    expect([...doc.atoms.values()].some((a) => a.nudge)).toBe(false);
  });

  it('gives the same room to a view placed from the 3-D Model window', () => {
    const doc = nitro();
    const view = places(doc).map(([x, y]) => apply(TILT, [(x - 100) / 10, (y - 100) / 10, 0])).map(([x, y, z]) => [x, -y, z] as [number, number, number]);
    doc.edit('Place', () => { placeView(doc, ids(doc), view); });
    expect(doc.atoms.get(ids(doc)[7])!.nudge).toBeDefined();
  });

  it('switched off, a structure moved apart goes back to exact perspective at its next turn', async () => {
    const doc = nitro();
    turn(doc, TILT);
    bondRoomPrefs.on = false;
    const prep = await prepareTurn(doc, structuresOf(doc, ids(doc)), false, null);
    const want = space(doc);
    doc.edit('Turn', () => { prep.turn.apply(doc, IDENT, true); });
    near(places(doc), want.map((p) => p.slice(0, 2)));
  });
});
