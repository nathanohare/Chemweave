// Orbitals follow the structure they are on as it is turned in perspective. The pins of their lobes
// (chem/pins.ts) carry them about the page; here they are drawn again for the angle they are now seen at:
// foreshortened, end-on as circles, the lobe nearer the reader in front. Part of every change to a drawing
// (followPins), and of each step of a turn while it is dragged.
//
// A p orbital stands square to the plane of its atom's bonds once its structure has depth, unless it was
// pointed by hand; the others, and those, keep the direction they have on their atom. On a flat
// drawing nothing here applies: a p orbital stands up the page, as it is drawn in books.

import type { Atom, Bond, Doc, Entity, Shape } from '../model';
import { atomNormal, inPerspective, outOfFrame } from './atom-frame';
import { angleOfDir, orbitalAtom, orbitalDepths, orbitalPartsOf, orbitalShapes, pinIn3d, readOrbital, shapeCentre, turnedOnPage, type OrbitalKind, type OrbitalSpec } from './orbitals';
import type { V3 } from './perspective';
import { clearNodes, isPiPart, refitPi } from './pi-orbitals';
import { pinHeld, shapeAxis } from './pins';

type Before = ReadonlyMap<string, Entity | null>;

/** Draw every orbital the change touched (all of them, with no list of what it did) for the angle it is seen at now. */
export function followOrbitals(doc: Doc, before?: Before): void {
  let of: ReturnType<typeof orbitalPartsOf> | null = null;
  const seen = new Set<number>(), todo: Shape[][] = [];
  for (const s of doc.shapes.values()) {
    if (!s.orb || seen.has(s.id)) continue;
    of ??= orbitalPartsOf(doc);
    const parts = of(s.id);
    for (const p of parts) seen.add(p.id);
    if (parts.length) todo.push(parts);
  }
  if (!todo.length) return;
  const changed = before && changedAtoms(doc, before);
  for (const parts of todo) {
    if (isPiPart(parts[0])) {
      if (!before) refitPi(doc, parts, false);
      else {
        const atoms = parts.map((p) => p.pin?.ref[0]), near = (set: ReadonlySet<number>) => atoms.some((a) => a !== undefined && (set.has(a) || doc.neighbors(a).some((n) => set.has(n.id))));
        const lost = parts.some((p) => !p.pin);
        // (its lobes changed by a command, put back by an undo or read from a file: as they are)
        if (lost || near(changed!.moved)) refitPi(doc, parts, lost || near(changed!.other));
        else if (parts.some((p) => before.has('s' + p.id))) clearNodes(doc, parts);
        // (a lobe left over on an atom that was deleted goes with it)
        if (lost) for (const p of parts) {
          const was = (before.get('s' + p.id) as Shape | null | undefined)?.pin?.ref[0];
          if (was !== undefined && !doc.atoms.has(was) && doc.shapes.has(p.id) && !doc.shapes.get(p.id)!.pin) doc.removeShape(p.id);
        }
      }
    } else refit(doc, parts, before, changed?.moved);
  }
}

/** The atoms a change moved or changed in any way, and those it made other atoms of or gave other bonds. */
function changedAtoms(doc: Doc, before: Before): { moved: Set<number>; other: Set<number> } {
  const moved = new Set<number>(), other = new Set<number>();
  const what = (a: Atom) => `${a.z}|${a.charge}|${a.label ?? ''}|${a.radical ?? ''}|${a.isotope ?? ''}`;
  for (const [key, was] of before) {
    const id = Number(key.slice(1));
    if (key[0] === 'a') {
      const now = doc.atoms.get(id);
      moved.add(id);
      if (!now || !was || what(now) !== what(was as Atom)) other.add(id);
    } else if (key[0] === 'b') {
      const now = doc.bonds.get(id), old = was as Bond | null;
      if (now && old && now.order === old.order && now.a1 === old.a1 && now.a2 === old.a2) continue;
      for (const b of [now, old]) if (b) for (const a of [b.a1, b.a2]) { moved.add(a); other.add(a); }
    }
  }
  return { moved, other };
}

/** An s, p, d or hybrid orbital, or a single lobe. */
function refit(doc: Doc, parts: Shape[], before?: Before, moved?: ReadonlySet<number>): void {
  const atom = orbitalAtom(doc, parts);
  if (atom === undefined || parts[0].orb!.kind === 's' || !inPerspective(doc, atom)) return;
  const pinned = parts.find((p) => p.pin?.on === 'atom')!, pin = pinned.pin!;
  const now = readOrbital(parts);
  if (!now) return;
  const spec = now.spec;
  if (before && !pin.ref.some((id) => moved!.has(id)) && !doc.neighbors(atom).some((n) => moved!.has(n.id))) {
    if (parts.some((p) => { const was = before.get('s' + p.id) as Shape | null | undefined; return was?.orb && (was.rot ?? 0) !== (p.rot ?? 0) && was.geo === p.geo && was.orb.up?.join() === p.orb!.up?.join(); })) turnedByHand(doc, parts, spec);
    return;
  }
  const held = heldAxes(parts, pin, spec.kind);
  const up = upNow(doc, atom, pin, spec, held?.up);
  if (!up) return;
  const right = spec.kind === 'd' && held?.right ? outOfFrame(doc, pin, held.right) ?? undefined : undefined;
  const still = (a: readonly number[] | undefined, b: V3 | undefined) => (!a && !b) || (!!a && !!b && Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-5);
  if (still(spec.up, up) && still(spec.right, right)) return;
  draw(doc, parts, { ...spec, up, right, angle: angleOfDir({ x: up[0], y: up[1] }) }, doc.atoms.get(atom)!);
}

/**
 * The orbital's axes in the frame of its pin's atoms: as the pin keeps them, or, for one that lay in the
 * page until now, from the way each of its lobes was held there.
 */
function heldAxes(parts: Shape[], pin: NonNullable<Shape['pin']>, kind: OrbitalKind): { up: number[]; right?: number[] } | null {
  if (pin.dir3) return { up: pin.dir3, ...(pin.right3 ? { right: pin.right3 } : {}) };
  const dirs = parts.flatMap((p) => (p.pin?.dir && p.pin.ref.join() === pin.ref.join() ? [{ part: p.orb!.part, d: p.pin.dir }] : []));
  if (kind === 'd') {
    // (its lobes lie halfway between its axes: at 45°, 135°, 225° and 315° from the first)
    const of = (k: number) => { const p = dirs.find((x) => x.part === k)?.d, q = dirs.find((x) => x.part === (k + 2) % 4)?.d; return p ?? (q && { x: -q.x, y: -q.y }); };
    const a = of(0), b = of(3);
    return a && b ? { up: [(a.x + b.x) / Math.SQRT2, (a.y + b.y) / Math.SQRT2, 0], right: [(a.x - b.x) / Math.SQRT2, (a.y - b.y) / Math.SQRT2, 0] } : null;
  }
  for (const { part, d } of dirs) {
    // (the small or second lobe points the other way; a dz²'s ring is held by its axis)
    const k = kind === 'lobe' ? 1 : kind === 'dz2' ? (part === 1 ? -1 : 1) : part === 0 ? -1 : 1;
    return { up: [d.x * k, d.y * k, 0] };
  }
  return null;
}

/** Which way an orbital on an atom in perspective points now. */
function upNow(doc: Doc, atom: number, pin: NonNullable<Shape['pin']>, spec: OrbitalSpec, own: readonly number[] | undefined): V3 | null {
  const held = own ? outOfFrame(doc, pin, own) : null;
  if (spec.kind === 'p' && !spec.fixed) {
    const n = atomNormal(doc, atom);
    if (n) {
      const by = held ?? spec.up ?? [Math.sin((spec.angle * Math.PI) / 180), -Math.cos((spec.angle * Math.PI) / 180), 0];
      const d = n[0] * by[0] + n[1] * by[1] + n[2] * by[2], s = Math.abs(d) > 1e-3 ? Math.sign(d) : Math.sign(n[2]) || 1;
      return n.map((v) => v * s || 0) as V3;
    }
  }
  return held;
}

/** Draw the parts again in place, each phase and look as it is: the shape drawn last takes the lobe nearest the reader. */
function draw(doc: Doc, parts: Shape[], spec: OrbitalSpec, at: { x: number; y: number }): void {
  const depth = orbitalDepths(spec), all = orbitalShapes(spec, at, parts[0].orb!.id);
  const byPart = new Map(parts.map((p) => [p.orb!.part, p]));
  // (a part deleted by hand stays deleted)
  const order = [...all.keys()].filter((i) => byPart.has(i)).sort((a, b) => depth[a] - depth[b] || a - b);
  const slots = [...parts].sort((a, b) => (a.z ?? 0) - (b.z ?? 0) || a.id - b.id);
  if (order.length !== slots.length) return;
  order.forEach((part, i) => {
    const slot = slots[i], was = byPart.get(part)!, sh = all[part];
    const { id: _id, z: _z, stack: _s, name: _n, ...rest } = was;
    const c = shapeCentre(sh), held = was.pin && pinHeld(doc, was.pin, c, shapeAxis(sh)!);
    const geo = { kind: sh.kind, geo: sh.geo, x1: sh.x1, y1: sh.y1, x2: sh.x2, y2: sh.y2, rot: sh.rot, orb: sh.orb };
    const gone = Object.fromEntries(Object.keys(slot).filter((k) => !(k in rest) && !(k in geo) && !['id', 'z', 'stack', 'name'].includes(k)).map((k) => [k, undefined]));
    doc.updateShape(slot.id, { ...gone, ...rest, ...geo, pin: held ? pinIn3d(doc, held, spec) : was.pin });
  });
}

/** Lobes turned on the page by hand: the orbital points that way on its atom from now on, leaning out of the page as it did. */
function turnedByHand(doc: Doc, parts: Shape[], spec: OrbitalSpec): void {
  const lobe = parts.find((p) => p.kind === 'geo'), a = lobe && shapeAxis(lobe);
  if (!lobe || !a || !spec.up) return;
  const want = orbitalShapes(spec, { x: 0, y: 0 })[lobe.orb!.part], b = want && shapeAxis(want);
  if (!b) return;
  const by = Math.atan2(b.x * a.y - b.y * a.x, a.x * b.x + a.y * b.y);
  if (Math.abs(by) < 0.005) return;
  const next = { ...spec, up: turnedOnPage(spec.up, by), ...(spec.right ? { right: turnedOnPage(spec.right, by) } : {}), fixed: true };
  const tags = orbitalShapes(next, { x: 0, y: 0 }, lobe.orb!.id);
  for (const p of parts) doc.updateShape(p.id, { orb: tags[p.orb!.part].orb, ...(p.pin ? { pin: pinIn3d(doc, p.pin, next) } : {}) });
}
