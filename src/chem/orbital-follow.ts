// Orbitals follow the structure they are on as it is turned in perspective. The pins of their lobes
// (chem/pins.ts) carry them about the page; here they are drawn again for the angle they are now seen at:
// foreshortened, end-on as circles, the lobe nearer the reader in front. Part of every change to a drawing
// (followPins), and of each step of a turn while it is dragged.
//
// A p orbital stands square to the plane of its atom's bonds once its structure has depth, unless it was
// pointed by hand; the others, and those, keep the direction they have on their atom. On a flat
// drawing nothing here applies: a p orbital stands up the page, as it is drawn in books.

import { outsideValence, type Atom, type Bond, type Doc, type Entity, type OrbitalTag, type PiTag, type Shape } from '../model';
import { atomNormal, awayFromBonds, inPerspective, intoFrame, outOfFrame } from './atom-frame';
import { angleOfDir, belongsOver, coversLabel, hasLabel, labelGap, offLabels, orbitalAtom, orbitalDepths, orbitalPartsOf, orbitalShapes, pinIn3d, readOrbital, shapeCentre, startNow, turnedOnPage, type OrbitalKind, type OrbitalSpec } from './orbitals';
import { apply, type M3, type V3 } from './perspective';
import { asHybrid } from './hybrid';
import { atomsKey, clearCoefs, clearNodes, isMark, isPiPart, keepPlace, pageAngle, refitPi, seeThrough, shows } from './pi-orbitals';
import { pinHeld, shapeAxis } from './pins';

type Before = ReadonlyMap<string, Entity | null>;

/** Draw every orbital the change touched (all of them, with no list of what it did) for the angle it is seen at now. */
export function followOrbitals(doc: Doc, before?: Before): void {
  looseMarks(doc);
  if (before) { keepObjects(doc, before); sigmaBonds(doc); }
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
  // (the π systems an object was drawn over again: two that were joined become one object, the first's)
  const drawn = new Set<string>();
  for (const parts of todo) {
    if (isPiPart(parts[0])) {
      if (!before) refitPi(doc, parts, false);
      else {
        const atoms = parts.map((p) => p.pin?.ref[0]), near = (set: ReadonlySet<number>) => atoms.some((a) => a !== undefined && (set.has(a) || doc.neighbors(a).some((n) => set.has(n.id))));
        const lost = parts.some((p) => !p.pin), was = atomsKey(parts);
        // (its lobes changed by a command, put back by an undo or read from a file: as they are)
        if (lost || near(changed!.moved)) {
          const id = parts[0].orb!.id;
          refitPi(doc, parts, lost || near(changed!.other));
          const now = id === undefined ? parts : [...doc.shapes.values()].filter((s) => isPiPart(s) && s.orb!.id === id), key = atomsKey(now);
          if (key !== was && drawn.has(key)) { for (const s of now) doc.removeShape(s.id); continue; }
          if (key) drawn.add(key);
        }
        else if (parts.some((p) => before.has('s' + p.id))) clearNodes(doc, parts);
        // (a lobe left over on an atom that was deleted goes with it)
        if (lost) for (const p of parts) {
          const was = (before.get('s' + p.id) as Shape | null | undefined)?.pin?.ref[0];
          if (was !== undefined && !doc.atoms.has(was) && doc.shapes.has(p.id) && !doc.shapes.get(p.id)!.pin) doc.removeShape(p.id);
        }
      }
    } else refit(doc, parts, before, changed?.moved);
  }
  if (before) { keepClear(doc); keepOver(doc); clearOthers(doc, before); sigmaBonds(doc); }
}

/** Draw the π bonds under the orbitals that ask for it (PiTag.sigma) as single bonds, and all others as they are. */
export function sigmaBonds(doc: Doc): void {
  const on = new Map<number | string, Set<number>>(), want = new Set<number>(), visible = new Set<number | string>();
  for (const s of doc.shapes.values()) {
    if (!s.orb?.pi?.sigma || s.orb.pi.mark || !isPiPart(s) || s.pin?.on !== 'atom') continue;
    const key = s.orb.id ?? `g${s.grp ?? ''}`, atoms = on.get(key);
    // (a line of no width shows nothing, whatever its transparency, nor does the fill of a lobe that has none)
    if (shows(s) && !s.hidden && ((!!s.filled && (s.transparency ?? 0) < 1) || ((s.lineTransparency ?? 0) < 1 && s.lineWidth !== 0))) visible.add(key);
    // (not an atom whose lobes were deleted by hand: nothing there shows its π electrons)
    if (s.orb.pi.off) continue;
    if (atoms) atoms.add(s.pin.ref[0]); else on.set(key, new Set([s.pin.ref[0]]));
  }
  for (const [key, atoms] of on) if (visible.has(key)) for (const a of atoms) for (const id of doc.adj.get(a) ?? []) {
    const b = doc.bonds.get(id)!;
    const { order } = asHybrid(b);
    if (order > 1 && order <= 3 && atoms.has(b.a1) && atoms.has(b.a2)) want.add(id);
  }
  if (!want.size && !doc.hasSigmaBonds) return;
  for (const b of doc.bonds.values()) if (!!b.sigma !== want.has(b.id)) doc.updateBond(b.id, { sigma: want.has(b.id) || undefined });
}

/** The coefficients of an orbital that was dragged off its structure go with it: they come loose as its lobes do (chem/pins.ts), however near an atom they are. */
function looseMarks(doc: Doc): void {
  const marks: Shape[] = [], held = new Set<number>(), loose = new Set<number>();
  for (const s of doc.shapes.values()) {
    const id = s.orb?.id;
    if (id === undefined || !isPiPart(s)) continue;
    if (isMark(s)) { if (s.pin) marks.push(s); } else if (shows(s)) (s.pin ? held : loose).add(id);
  }
  // (with no lobe left at all, they were deleted: the numbers go too, see keepObjects)
  for (const s of marks) if (loose.has(s.orb!.id!) && !held.has(s.orb!.id!)) doc.updateShape(s.id, { pin: undefined });
}

/** Move the coefficients that another orbital, put or drawn again in this change, came to lie over. */
function clearOthers(doc: Doc, before: Before): void {
  const touched = new Set<number | undefined>(), objects = new Map<number, Shape[]>();
  for (const key of before.keys()) { const s = key[0] === 's' ? doc.shapes.get(Number(key.slice(1))) : undefined; if (s?.orb) touched.add(s.orb.id); }
  if (!touched.size) return;
  for (const s of doc.shapes.values()) { const id = s.orb?.id; if (id === undefined || !isPiPart(s)) continue; const l = objects.get(id); if (l) l.push(s); else objects.set(id, [s]); }
  for (const [id, parts] of objects) if (touched.size > Number(touched.has(id)) && parts.some(isMark)) clearCoefs(doc, parts);
}

/** Put every lobe over its structure or behind it as it now belongs: the page rotated, or a label come, gone or moved. One that changes sides leaves the place in the stack it had. */
function keepOver(doc: Doc): void {
  let objects: Map<number | undefined, boolean> | null = null;
  // (whether an atom of the object has a label: all its lobes are see-through then, where their colors are compared)
  const labeled = (s: Shape): boolean => {
    if (!objects) { objects = new Map(); for (const x of doc.shapes.values()) if (isPiPart(x) && !isMark(x) && x.pin?.on === 'atom') { const a = doc.atoms.get(x.pin.ref[0]); if (a && !objects.get(x.orb!.id)) objects.set(x.orb!.id, hasLabel(doc, a)); } }
    return !!objects.get(s.orb!.id);
  };
  for (const s of [...doc.shapes.values()]) {
    if (!s.orb || s.pin?.on !== 'atom' || !doc.atoms.has(s.pin.ref[0]) || !shows(s)) continue;
    const over = belongsOver(doc, s, inPerspective(doc, s.pin.ref[0]));
    if (over === undefined) continue;
    const deep = inPerspective(doc, s.pin.ref[0]), pi = s.orb.pi, veil = !!pi && !pi.center && deep && (pi.tone ? labeled(s) : over && coversLabel(doc, s.pin.ref[0], s));
    if (over === !!s.orb.front && veil === !!pi?.veil) continue;
    const { front: _, ...rest } = s.orb, { veil: __, ...own } = pi ?? {}, orb: OrbitalTag = pi ? { ...rest, pi: { ...own, ...(veil ? { veil } : {}) } as PiTag } : rest;
    const now = over ? { ...orb, front: true } : orb, same = Math.abs((s.transparency ?? 0) - (seeThrough(s.orb) ?? 0)) < 1e-6;
    doc.updateShape(s.id, { orb: now, ...(over === !!s.orb.front ? {} : { stack: undefined }), ...(pi && same ? { transparency: seeThrough(now), ...(s.lineTransparency === s.transparency ? { lineTransparency: seeThrough(now) } : {}) } : {}) });
  }
}

/** Move every lobe out from its atom, or back in, by as much as the label there now is larger or smaller than the one it was drawn clear of; what was done to it by hand stays. */
function keepClear(doc: Doc): void {
  const gaps = new Map<number, ReturnType<typeof labelGap>>();
  for (const s of [...doc.shapes.values()]) {
    if (s.kind !== 'geo' || s.orb?.gap === undefined || s.orb.pi?.center || s.pin?.on !== 'atom' || !doc.atoms.has(s.pin.ref[0])) continue;
    const id = s.pin.ref[0], gap = gaps.get(id) ?? labelGap(doc, id), axis = shapeAxis(s)!;
    gaps.set(id, gap);
    const to = startNow(s, gap), by = to - s.orb.gap;
    if (Math.abs(by) < 1e-3) continue;
    const x = axis.x * by, y = axis.y * by, box = { x1: s.x1 + x, y1: s.y1 + y, x2: s.x2 + x, y2: s.y2 + y };
    const pin = pinHeld(doc, s.pin, shapeCentre(box), axis);
    doc.updateShape(s.id, { ...box, orb: { ...s.orb, gap: to }, ...(pin ? { pin } : {}) });
  }
}

/**
 * What was deleted or taken away by hand from the objects of π systems: a lobe leaves a part with nothing to
 * see in its place, so its object goes on as it was; the last one to see takes those with it. A lobe
 * dragged off its atom on its own is a shape like any other from then on.
 */
function keepObjects(doc: Doc, before: Before): void {
  const all = new Map<number, Shape[]>(), out = new Map<number, Shape[]>(), loose: Shape[] = [];
  for (const [key, e] of before) {
    const was = key[0] === 's' ? e as Shape | null : null, id = was?.orb?.id;
    if (!was || id === undefined || !isPiPart(was) || was.pin?.on !== 'atom' || !doc.atoms.has(was.pin.ref[0])) continue;
    const now = doc.shapes.get(was.id);
    if (now && (!isPiPart(now) || now.pin || now.orb!.id !== id)) continue;
    const l = out.get(id);
    if (l) l.push(was); else out.set(id, [was]);
    if (now) loose.push(now);
  }
  if (!out.size) return;
  for (const s of doc.shapes.values()) if (isPiPart(s) && s.orb!.id !== undefined && out.has(s.orb!.id)) { const l = all.get(s.orb!.id); if (l) l.push(s); else all.set(s.orb!.id, [s]); }
  for (const [id, gone] of out) {
    const mine = loose.filter((s) => s.orb!.id === id), left = (all.get(id) ?? []).filter((s) => !mine.includes(s));
    // (all of it dragged off, or as much as came loose of it: see refitPi)
    const still = left.filter((s) => { const was = before.get('s' + s.id) as Shape | null | undefined; return !was || (Math.abs(was.x1 - s.x1) < 1e-3 && Math.abs(was.y1 - s.y1) < 1e-3); });
    if (mine.length && !still.some(shows)) continue;
    if (!left.some(shows)) { for (const s of left) doc.removeShape(s.id); continue; }
    for (const s of mine) doc.updateShape(s.id, { orb: undefined, ...(s.fill === 'shaded' ? { gradRadial: true } : {}) });
    // (a blended surface or the coefficients drawn again, all the object's parts changed, has as many as it needs now: none was deleted)
    const has = new Set(left.map((s) => s.orb!.part)), again = left.every((s) => before.has('s' + s.id));
    for (const s of gone) if (!has.has(s.orb!.part) && !(again && (s.orb!.pi!.sheet !== undefined || s.orb!.pi!.mark))) { has.add(s.orb!.part); keepPlace(doc, s, left[0]); }
  }
}

/** An orbital on an atom whose neighbors don't tell how it is turned about its bond: which way it points in space. */
export interface HeldAxes { key: string; atom: number; up: V3; right?: V3 }
const heldKey = (s: Shape): string => `${s.orb!.id ?? `s${s.id}`}|${s.pin!.ref[0]}`;

/**
 * The orbitals on the atoms of each of these pieces that a turn out of the page has to carry itself (carryAxes): on a
 * lone atom or a straight run of them, where nothing in the drawing tells how far it was turned about its own line.
 * (All pieces at once: the drawing's shapes are gone through once, not for each.)
 */
export function axesToCarry(doc: Doc, pieces: readonly Iterable<number>[]): HeldAxes[][] {
  const out = pieces.map(() => new Map<string, HeldAxes>()), pieceOf = new Map<number, number>();
  pieces.forEach((ids, k) => { for (const id of ids) pieceOf.set(id, k); });
  const of = orbitalPartsOf(doc);
  for (const s of doc.shapes.values()) {
    if (!s.orb || s.orb.kind === 's' || s.orb.pi?.mark || s.pin?.on !== 'atom' || s.pin.ref.length > 2) continue;
    const mine = out[pieceOf.get(s.pin.ref[0]) ?? -1];
    if (!mine || mine.has(heldKey(s))) continue;
    // (a flat drawing's p orbital stands up the page for one square to it)
    const own = !s.pin.dir3 && s.orb.kind === 'p' && !s.orb.fixed ? null : heldAxes(of(s.id), s.pin, s.orb.kind as OrbitalKind);
    const up = own ? outOfFrame(doc, s.pin, own.up) : s.orb.kind === 'p' ? [0, 0, 1] as V3 : null, right = own?.right && outOfFrame(doc, s.pin, own.right);
    if (up) mine.set(heldKey(s), { key: heldKey(s), atom: s.pin.ref[0], up, ...(right ? { right } : {}) });
  }
  return out.map((m) => [...m.values()]);
}

/** Turn those orbitals with their atoms, which were put in their places by the turn `R` of each lot (inside the edit). */
export function carryAxes(doc: Doc, turned: readonly { held: readonly HeldAxes[]; R: M3 }[]): void {
  const by = new Map(turned.flatMap(({ held, R }) => held.map((h) => [h.key, { h, R }] as const)));
  if (!by.size) return;
  for (const s of doc.shapes.values()) {
    const got = s.orb && !s.orb.pi?.mark && s.pin?.on === 'atom' ? by.get(heldKey(s)) : undefined;
    if (!got) continue;
    const { h, R } = got, dir3 = intoFrame(doc, s.pin!, apply(R, h.up)), right3 = h.right && intoFrame(doc, s.pin!, apply(R, h.right));
    if (dir3) doc.updateShape(s.id, { pin: { ...s.pin!, dir3, ...(right3 ? { right3 } : {}) } });
  }
}

/** The atoms a change moved or changed in any way, and those it made other atoms of or gave other bonds. */
function changedAtoms(doc: Doc, before: Before): { moved: Set<number>; other: Set<number> } {
  const moved = new Set<number>(), other = new Set<number>();
  const what = (a: Atom) => `${a.z}|${a.charge}|${a.label ?? ''}|${a.radical ?? ''}`;
  for (const [key, was] of before) {
    const id = Number(key.slice(1));
    if (key[0] === 'a') {
      const now = doc.atoms.get(id);
      moved.add(id);
      if (!now || !was || what(now) !== what(was as Atom)) other.add(id);
    } else if (key[0] === 'b') {
      const now = doc.bonds.get(id), old = was as Bond | null;
      // (a bond made a hydrogen or ionic bond, or an ordinary one again, holds other electrons at the same order)
      if (now && old && now.order === old.order && outsideValence(now) === outsideValence(old) && now.a1 === old.a1 && now.a2 === old.a2) continue;
      for (const b of [now, old]) if (b) for (const a of [b.a1, b.a2]) { moved.add(a); other.add(a); }
    }
  }
  return { moved, other };
}

/** An s, p, d or hybrid orbital, or a single lobe. */
function refit(doc: Doc, parts: Shape[], before?: Before, moved?: ReadonlySet<number>): void {
  const atom = orbitalAtom(doc, parts);
  if (parts[0].orb!.kind === 's') return;
  const rotated = () => !!before && parts.some((p) => { const was = before.get('s' + p.id) as Shape | null | undefined; return was?.orb && (was.rot ?? 0) !== (p.rot ?? 0) && was.geo === p.geo && was.orb.up?.join() === p.orb!.up?.join(); });
  if (atom === undefined) {
    // (seen in perspective but on no atom: turned on the page by hand, it points that way)
    const now = parts[0].orb!.up && rotated() ? readOrbital(parts) : null;
    if (now) turnedByHand(doc, parts, now.spec);
    return;
  }
  if (!inPerspective(doc, atom)) { flattened(doc, parts, atom); return; }
  const pinned = parts.find((p) => p.pin?.on === 'atom')!, pin = pinned.pin!;
  const now = readOrbital(parts);
  if (!now) return;
  const spec = now.spec;
  if (before && !pin.ref.some((id) => moved!.has(id)) && !doc.neighbors(atom).some((n) => moved!.has(n.id))) {
    if (rotated()) turnedByHand(doc, parts, spec);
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

/** An orbital seen in perspective whose structure is a flat drawing again: in the page, a p orbital up it, the others the way they lean on it. */
function flattened(doc: Doc, parts: Shape[], atom: number): void {
  const now = parts.some((p) => p.orb!.up) ? readOrbital(parts) : null;
  if (!now?.spec.up) return;
  const { up, right: _, ...spec } = now.spec, on = Math.hypot(up[0], up[1]) > 0.1;
  const away = on || spec.kind === 'lobe' || spec.kind === 'd' || spec.kind === 'dz2' ? null : awayFromBonds(doc, atom);
  draw(doc, parts, { ...spec, angle: spec.kind === 'p' && !spec.fixed ? pageAngle(doc, atom) : on ? spec.angle : away ? angleOfDir({ x: away[0], y: away[1] }) : 0 }, doc.atoms.get(atom)!);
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
  const depth = orbitalDepths(spec), atom = orbitalAtom(doc, parts), all = orbitalShapes(spec, at, parts[0].orb!.id, atom === undefined ? undefined : labelGap(doc, atom));
  if (atom !== undefined) for (const s of all) s.orb = offLabels(doc, atom, s);
  const byPart = new Map(parts.map((p) => [p.orb!.part, p]));
  // (a part deleted by hand stays deleted)
  const order = [...all.keys()].filter((i) => byPart.has(i)).sort((a, b) => depth[a] - depth[b] || a - b);
  const slots = [...parts].sort((a, b) => (a.z ?? 0) - (b.z ?? 0) || a.id - b.id);
  if (order.length !== slots.length) return;
  // (a lobe that comes to the other side of the structure leaves the place in the stack it had, as a file gives every object one)
  const restack = slots.some((s) => s.stack !== undefined) && parts.some((p) => !!p.orb!.front !== !!all[p.orb!.part]?.orb?.front);
  order.forEach((part, i) => {
    const slot = slots[i], was = byPart.get(part)!, sh = all[part];
    const { id: _id, z: _z, stack: _s, name: _n, ...rest } = was;
    const c = shapeCentre(sh), held = was.pin && pinHeld(doc, was.pin, c, shapeAxis(sh)!);
    const geo = { kind: sh.kind, geo: sh.geo, x1: sh.x1, y1: sh.y1, x2: sh.x2, y2: sh.y2, rot: sh.rot, orb: sh.orb };
    const gone = Object.fromEntries(Object.keys(slot).filter((k) => !(k in rest) && !(k in geo) && !['id', 'z', 'stack', 'name'].includes(k)).map((k) => [k, undefined]));
    doc.updateShape(slot.id, { ...gone, ...rest, ...geo, pin: held ? pinIn3d(doc, held, spec) : was.pin, ...(restack ? { stack: undefined } : {}) });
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
  // (a part a file numbers past those this kind of orbital has stays as it is)
  for (const p of parts) if (tags[p.orb!.part]) doc.updateShape(p.id, { orb: tags[p.orb!.part].orb, ...(p.pin ? { pin: pinIn3d(doc, p.pin, next) } : {}) });
}
