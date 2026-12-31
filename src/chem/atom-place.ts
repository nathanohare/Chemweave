// Where an atom of a structure turned in 3-D is in space, and where it is drawn. They are the same but
// for an atom moved a little along the page so that the bond to it shows (bond-room.ts): Atom.nudge says
// how far, and the next turn starts from its place in space, so turning back brings its shape back.

import type { Atom } from '../model';

type Placed = Pick<Atom, 'x' | 'y' | 'depth' | 'nudge'>;

/** An atom's place in space: x right, y down the page, z toward the reader (0 with no depth). */
export function spaceOf(a: Placed): [number, number, number] {
  const n = a.depth === undefined ? undefined : a.nudge;
  return n ? [a.x - n.dx, a.y - n.dy, a.depth!] : [a.x, a.y, a.depth ?? 0];
}

/** An atom's nudge once its structure is turned, mirrored or scaled in the page by `f`, as an update when it has one. */
export function nudgeOver(a: Placed, f: (p: { x: number; y: number }) => { x: number; y: number }): { nudge?: { dx: number; dy: number } } {
  if (!a.nudge) return {};
  const p = f({ x: a.x, y: a.y }), q = f({ x: a.x - a.nudge.dx, y: a.y - a.nudge.dy });
  return { nudge: { dx: p.x - q.x, dy: p.y - q.y } };
}
