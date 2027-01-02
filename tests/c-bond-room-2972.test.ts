// @vitest-environment jsdom
// Room for a bond between two labels as a structure is turned (src/chem/bond-room.ts): it grows and
// shrinks smoothly, whichever way the labels run and however flat the bond is, and a side that holds an
// atom the turn cannot place is left whole. The places here are geometry, not chemistry.
import { describe, expect, it } from 'vitest';
import { Doc, type Atom } from '../src/model';
import { bondRoom, roomMemo } from '../src/chem/bond-room';
import { anglesTurn, apply, type M3 } from '../src/chem/perspective';
import { sceneOf, type MScene } from '../src/morph/scene';
import { setupTurn, guideAt } from '../src/morph/rotate';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { ACS_1996 } from '../src/style';

const L = ACS_1996.bondLength;

/**
 * OMe–SiMe3–OMe, the middle label written either way round. The right bond is drawn at `deg` and
 * foreshortened to `flat` of its length in space; the left one lies flat, up and to the left.
 */
function chain(deg: number, flat: number, middle: Partial<{ just: 'auto' | 'left' | 'right' }> = {}): Doc {
  const doc = new Doc();
  doc.style = { ...ACS_1996 };
  const r = flat * L, dz = Math.sqrt(Math.max(0, L * L - r * r));
  doc.edit('Build', () => {
    const b = doc.addAtom(200, 200, 14, { label: 'SiMe3', ...middle }).id;
    const a = doc.addAtom(200 - L * Math.cos(Math.PI / 6), 200 - L / 2, 8, { label: 'OMe' }).id;
    const c = doc.addAtom(200 + r * Math.cos((deg * Math.PI) / 180), 200 + r * Math.sin((deg * Math.PI) / 180), 8, { label: 'OMe' }).id;
    for (const id of [a, b]) doc.updateAtom(id, { depth: 0 });
    doc.updateAtom(c, { depth: dz });
    doc.addBond(a, b);
    doc.addBond(b, c);
  });
  return doc;
}

/** How far the one atom that moves is moved, in points. */
function room(doc: Doc): number {
  const moved = [...bondRoom(doc, [...doc.atoms.keys()], roomMemo()).values()];
  expect(moved.length).toBeLessThan(2);
  const n = moved[0]?.nudge;
  return n ? Math.hypot(n.dx, n.dy) : 0;
}

/** The largest step from one reading to the next. */
const biggestStep = (xs: number[]): number => xs.reduce((most, x, i) => (i ? Math.max(most, Math.abs(x - xs[i - 1])) : 0), 0);

describe('room for a bond, as the drawing changes', () => {
  it('does not hop when the turn swings the label round', () => {
    // (the side a label runs to turns over as its bonds lean the other way: SiMe3 is written Me3Si)
    const steps: number[] = [];
    for (let deg = 0; deg <= 60; deg += 1) steps.push(room(chain(deg, 0.7)));
    expect(steps.some((x) => x > 1)).toBe(true);
    expect(biggestStep(steps)).toBeLessThan(0.2);
  });

  it('gives the room the label needs whichever way it runs', () => {
    // (at 20° it is written one way round and at 40° the other, and both need room)
    for (const deg of [20, 40]) expect(room(chain(deg, 0.7))).toBeGreaterThan(1);
  });

  it('comes in without a step as a bond leaves the page', () => {
    const steps: number[] = [];
    for (let f = 1; f > 0.9; f -= 0.002) steps.push(room(chain(70, f)));
    expect(steps.some((x) => x > 0.5)).toBe(true);
    expect(biggestStep(steps)).toBeLessThan(0.1);
  });

  it('still leaves a bond drawn its full length alone', () => {
    expect(room(chain(70, 1))).toBe(0);
  });

  it('keeps a label the user has put on one side on that side', () => {
    // (pinned left, the letters run away from the right bond whatever the bonds do, so it needs no room)
    expect(room(chain(40, 0.9, { just: 'right' }))).toBeGreaterThan(1);
    expect(room(chain(40, 0.9, { just: 'left' }))).toBe(0);
  });

  it('leaves a side whole when an atom drawn since the turn has no place in space', () => {
    const doc = chain(70, 0.7);
    const [, , c] = [...doc.atoms.keys()];
    expect(room(doc)).toBeGreaterThan(1);
    const at = doc.atoms.get(c)!;
    const drawn = doc.edit('Draw', () => {
      const n = doc.addAtom(at.x + L, at.y, 8, { label: 'OMe' }).id;
      doc.addBond(c, n);
      return n;
    });
    const apart = (p: Atom, q: Atom) => Math.hypot(p.x - q.x, p.y - q.y);
    const was = apart(doc.atoms.get(c)!, doc.atoms.get(drawn)!);
    for (const [id, p] of bondRoom(doc, [...doc.atoms.keys()], roomMemo())) doc.updateAtom(id, p);
    expect(room(doc)).toBe(0);
    // the bond to the atom drawn since is still the length it was drawn, not stretched or bent
    expect(apart(doc.atoms.get(c)!, doc.atoms.get(drawn)!)).toBeCloseTo(was, 6);
  });

  it('moves an atom of the side that the rotation left out, and adds to the room it already had', () => {
    // (a hydrogen drawn by a wedge as a rotation is released is bonded to the structure but not among its atoms)
    const doc = chain(70, 0.7);
    const [a, b, c] = [...doc.atoms.keys()];
    const beyond = doc.edit('Draw', () => {
      const n = doc.addAtom(doc.atoms.get(c)!.x + L, doc.atoms.get(c)!.y, 8, { label: 'OMe' }).id;
      doc.updateAtom(n, { depth: doc.atoms.get(c)!.depth, nudge: { dx: 1.5, dy: 0 } });
      doc.addBond(c, n);
      return n;
    });
    const out = bondRoom(doc, [a, b, c], roomMemo());
    const moved = out.get(beyond);
    const by = out.get(c)!;
    expect(moved, 'the atom beyond moves with its side').toBeDefined();
    expect(moved!.x! - doc.atoms.get(beyond)!.x).toBeCloseTo(by.x! - doc.atoms.get(c)!.x, 6);
    // its place in space is where it was: the room it had and the room it is given now add up
    expect(moved!.nudge!.dx).toBeCloseTo(1.5 + moved!.x! - doc.atoms.get(beyond)!.x, 6);
  });
});

/** Three atoms in space, drawn where the turn `R` puts them; `room` moves the last along the page, as a turn does to let its bond show. */
function poses(doc: Doc, at: readonly [number, number, number][], cx: number, R: M3, room: number): { ids: number[]; sc: MScene } {
  const ids = doc.edit('Draw', () => {
    const made = at.map((p, i) => {
      const [x, y, z] = apply(R, p);
      const a = doc.addAtom(cx + x + (i === 2 ? room : 0), 100 + y, i === 1 ? 8 : 6, { label: i === 1 ? 'OMe' : 'SiMe3' }).id;
      doc.updateAtom(a, { depth: z, xyz: [cx + x, 100 + y, -z], ...(i === 2 && room ? { nudge: { dx: room, dy: 0 } } : {}) });
      return a;
    });
    for (let i = 1; i < made.length; i++) doc.addBond(made[i - 1], made[i]);
    return made;
  });
  return { ids, sc: sceneOf(doc, ids, new Renderer({ getContext: () => null } as unknown as HTMLCanvasElement, { getContext: () => null } as unknown as HTMLCanvasElement)) };
}

describe('Animate Reaction, a turn of a structure with such room in it', () => {
  it('turns the structure as it is in space, and lets the room fade between the two drawings', () => withMeasure((t, s) => arialWidth(t, s), () => {
    const doc = new Doc(), ROOM = 4, LANDS = 3;
    const pts = [[-L, 0, 0], [0, 0, 0], [L / 2, (L * Math.sqrt(3)) / 2, 0]] as const;
    const A = poses(doc, pts, 100, anglesTurn(0, 70, 0), ROOM), B = poses(doc, pts, 400, anglesTurn(0, 20, 0), LANDS);
    const { setup } = setupTurn(A.sc, B.sc, null, null);
    const keys = A.ids.map(String);
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const at = guideAt(setup.guide, t);
      const p = at.pos.get(keys[1])!, q = at.pos.get(keys[2])!, dz = at.depth.get(keys[1])! - at.depth.get(keys[2])!;
      // the bond keeps the length it has in space, once the room going from the first drawing's to the second's is taken off
      expect(Math.hypot(p.x - q.x + (1 - t) * ROOM + t * LANDS, p.y - q.y, dz), `in space at ${t}`).toBeCloseTo(L, 4);
    }
    // the first frame is the drawing as it stands, room and all, and the last is the other drawing,
    // room and all, laid over it (setupTurn moves it so the two centre together)
    const first = guideAt(setup.guide, 0), last = guideAt(setup.guide, 1);
    for (const [k, id] of keys.entries()) {
      const a = doc.atoms.get(A.ids[k])!, p = first.pos.get(id)!;
      expect([p.x, p.y].map((v) => Math.round(v * 1000) / 1000), 'the first frame').toEqual([a.x, a.y].map((v) => Math.round(v * 1000) / 1000));
    }
    for (const k of [1, 2]) {
      const b = doc.atoms.get(B.ids[k])!, b0 = doc.atoms.get(B.ids[0])!;
      const p = last.pos.get(keys[k])!, p0 = last.pos.get(keys[0])!;
      expect([p.x - p0.x, p.y - p0.y].map((v) => Math.round(v * 1000) / 1000), 'the last frame').toEqual([b.x - b0.x, b.y - b0.y].map((v) => Math.round(v * 1000) / 1000));
    }
  }));
});
