// Expand Label for a label with a bond at each end, (CH2)2, CONH or OCH2: drawn out as the chain it stands for, one bond at
// its first atom and the other at its last, with the smaller side of the structure moved along to make room.

import { Doc, isWedge, type Atom, type Bond } from '../model';
import { add, angleOf, dist, mul, norm, sub, type Vec } from '../geom';
import { bondLength, sideOf, sproutDir } from './chemgeom';
import { endBonds, groupText, labelBridge, laterCentre, type LabelBridge } from './diatomic-bridge';
import { atomLabelGraph, diatomicOrder, type MiniGraph } from './labels';
import { moveRigid } from './join';
import { labelIsotopeAtom } from './label-own-marks';
import { hasImplicitH } from './elements';
import { plainWedges, tookPlace } from './expand';
import { alongLink, bendSide } from './molfile';
import { stereoAnchor, turnedDisplay, wedgeEnd } from './stereo';
import { keepChairs } from './ring-views';
import { bracketedCopy, followBrackets } from './bracket-refit';

/**
 * The reading of every other label with a bond at each end among `ids`, as the drawing has it now:
 * the atom at the far end of each, which is the end of its text the label is read from. Only labels
 * read by the way they are drawn, whose bonds say nothing about which character each meets.
 */
function bridgeReadings(doc: Doc, ids: Iterable<number>, skip: number): Map<number, number> {
  const out = new Map<number, number>();
  for (const id of ids) {
    const a = doc.atoms.get(id);
    if (id === skip || !a?.label) continue;
    const bonds = (doc.adj.get(id) ?? []).map((b) => doc.bonds.get(b)!);
    if (bonds.length !== 2 || bonds.some((b) => (b.a1 === id ? b.beginAttach : b.endAttach) !== undefined)) continue;
    const link = labelBridge(doc, a), far = link && doc.bonds.get(link.second);
    if (far) out.set(id, far.a1 === id ? far.a2 : far.a1);
  }
  return out;
}

/** The atom at the far end of a label read between its two bonds, as bridgeReadings keeps it. */
function farEnd(doc: Doc, id: number): number | undefined {
  const link = labelBridge(doc, doc.atoms.get(id)), far = link && doc.bonds.get(link.second);
  return far ? (far.a1 === id ? far.a2 : far.a1) : undefined;
}

/**
 * Say in the drawing itself what each of those labels was read as, where turning its side has made
 * it read the other way round (a CONH that would become an HNOC): the bond at its far end is marked
 * as meeting the label's last atom, which is what a file says for it (ChemDraw's BeginAttach), so
 * that Expand Label on one group never reverses another beside it.
 */
function keepBridgeReadings(doc: Doc, readings: Map<number, number>, moved: { from: number; to: number }): void {
  for (const [id, was] of readings) {
    // (a label that was joined to the one drawn out is joined to the end of the chain it became)
    const atFar = was === moved.from ? moved.to : was;
    const a = doc.atoms.get(id);
    if (!a?.label || farEnd(doc, id) === atFar) continue;
    const text = a.label;
    let last = text.length - 1;
    while (last > 0 && !/[A-GI-Z]/.test(text[last])) last--; // bounded: last goes down to 0
    const bonds = (doc.adj.get(id) ?? []).map((b) => doc.bonds.get(b)!);
    const mark = (b: Bond | undefined, ch: number | undefined) => { if (b) doc.updateBond(b.id, b.a1 === id ? { beginAttach: ch } : { endAttach: ch }); };
    const far = bonds.find((b) => (b.a1 === id ? b.a2 : b.a1) === atFar), near = bonds.find((b) => b !== far);
    mark(far, last);
    if (farEnd(doc, id) === atFar) continue;
    mark(far, undefined);
    // (the other way round: the bond at the near end is the one marked)
    mark(near, last);
    if (farEnd(doc, id) === atFar) continue;
    // (neither says it: left as it was drawn)
    mark(near, undefined);
  }
}

/** How a label with a bond at each end is drawn out: its atoms, which of them stays where the label is, and the bond that goes to `far` with the atoms past it. */
interface Plan { link: LabelBridge; here: number; far: number; bond: Bond; side: Set<number> }

/** `stay`: an atom whose side stays where it is (drawOutCut); else the larger side does. */
function planOf(doc: Doc, a: Atom | undefined, stay?: number): Plan | null {
  if (!a?.label || a.group || a.xyz || a.depth !== undefined || a.isotope || diatomicOrder(a.label)) return null;
  const link = labelBridge(doc, a);
  // (nor one with an atom whose hydrogens a drawing doesn't add by itself, a charge, a radical or an isotope: CD2CH2)
  // (a hydrogen or ionic bond on it would have to follow one of the atoms, which the drawing doesn't say)
  if ((doc.adj.get(a.id) ?? []).length !== 2) return null;
  if (!link?.at || link.gives !== undefined || link.graph.atoms.some((x) => x.dummy || x.charge || x.rad || x.iso || !hasImplicitH(x.z))) return null;
  // (nor one with a ring in it, whose shape a chain doesn't give: NPhCO)
  if (link.graph.bonds.length >= link.graph.atoms.length) return null;
  const last = doc.bonds.get(link.second)!, first = doc.bonds.get((doc.adj.get(a.id) ?? []).find((id) => id !== link.second)!)!;
  // (nor one with a double bond that has an E or Z, in it or to it: the label says neither, or the drawing says which one, and a chain
  // laid out in a zigzag would answer for it)
  // (an end that lost its bond, CH=CH with one side erased, has none)
  const lostEnd = stay === undefined ? undefined : sideOf(doc, last.a1 === a.id ? last.a2 : last.a1, a.id)?.has(stay) ? 0 : link.at;
  const single = (k: number) => link.graph.bonds.filter((b) => b.a === k || b.b === k).length < 2 && (k === lostEnd || (k !== 0 && k !== link.at));
  if (last.order === 2 || first.order === 2 || link.graph.bonds.some((b) => b.order === 2 && !single(b.a) && !single(b.b))) return null;
  const past = (b: Bond) => sideOf(doc, b.a1 === a.id ? b.a2 : b.a1, a.id);
  const end = past(last), start = past(first);
  // (in a ring there is no side to move: the ring would have to be drawn again)
  if (!end || !start) return null;
  const moves = stay === undefined ? end.size <= start.size : !end.has(stay);
  const side = moves ? end : start;
  // (a perspective drawing's atoms are kept as they are placed)
  if ([...side].some((id) => doc.atoms.get(id)?.xyz)) return null;
  return moves ? { link, here: 0, far: link.at, bond: last, side } : { link, here: link.at, far: 0, bond: first, side };
}

/** Can Expand Label draw this label out as a chain between its two bonds? */
export const expandsBetween = (doc: Doc, a: Atom | undefined): boolean => planOf(doc, a) !== null;

/** Draw the label out between its two bonds; the atoms it became (none where it can't be). Call inside an edit. */
export function expandBetween(doc: Doc, id: number, stay?: number): number[] {
  if (!planOf(doc, doc.atoms.get(id), stay)) return [];
  // (a wedge at an end with two different groups, CMe(OH)CH2, shows no R or S, and none is made up)
  plainWedges(doc, id);
  const a = doc.atoms.get(id), plan = planOf(doc, a, stay);
  if (!a || !plan) return [];
  const { link, link: { graph }, here, far, bond, side } = plan, L = bondLength(doc, a);
  const past = (b: Bond) => doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!, second = doc.bonds.get(link.second)!;
  const out = bendSide(past(doc.bonds.get((doc.adj.get(id) ?? []).find((b) => b !== link.second)!)!), a, past(second));
  const near = bond.a1 === id ? bond.a2 : bond.a1, was = { ...doc.atoms.get(near)! }, length = dist(was, a);
  const group = a.enhStereo, brackets = bracketedCopy(doc, doc.fragmentOf(id));
  const extra = a.s && a.s !== 1 ? { s: a.s } : {}, look = { ...extra, ...(a.color ? { color: a.color } : {}) };
  const said = new Map([bond, ...(doc.adj.get(id) ?? []).map((b) => doc.bonds.get(b)!)].map((b) => [b.id, { of: stereoAnchor(doc, b), wedge: wedgeEnd(doc, b)?.at === id }]));
  const wedged = (b: Bond) => said.get(b.id)!.wedge;
  // (how every other label between two bonds on the side about to be moved is read now, while its bonds are all there)
  const readings = bridgeReadings(doc, side, id);
  doc.removeBond(bond.id);
  for (const bid of [...(doc.adj.get(id) ?? [])]) {
    const b = doc.bonds.get(bid)!;
    if (b.a1 === id && b.beginAttach !== undefined) doc.updateBond(bid, { beginAttach: undefined });
    if (b.a2 === id && b.endAttach !== undefined) doc.updateBond(bid, { endAttach: undefined });
  }
  doc.updateAtom(id, { z: graph.atoms[here].z, label: null });
  const ids: number[] = [];
  ids[here] = id;
  const grow = (from: number, to: number, order: number, turn = (dir: Vec) => dir) => {
    const at = doc.atoms.get(ids[from])!, p = add(at, mul(turn(sproutDir(doc, at.id, order)), L));
    ids[to] = doc.addAtom(p.x, p.y, graph.atoms[to].z, look).id;
    doc.addBond(at.id, ids[to], order, 'solid', extra);
  };
  // the chain from one end to the other first, so that it runs on in a zigzag
  const next = graph.atoms.map(() => [] as { to: number; order: number }[]);
  for (const b of graph.bonds) { next[b.a].push({ to: b.b, order: b.order }); next[b.b].push({ to: b.a, order: b.order }); }
  const back = new Map<number, number>([[here, -1]]), queue = [here];
  for (let i = 0; i < queue.length; i++) for (const { to } of next[queue[i]]) if (!back.has(to)) { back.set(to, queue[i]); queue.push(to); }
  const chain: number[] = [];
  for (let k: number | undefined = far; k !== undefined && k !== here && k >= 0; k = back.get(k)) chain.unshift(k);
  // (with a wedge from the label on an atom that has one more group, CH(OH)CH2, the chain turns the way that leaves the group on the
  // side the saved file has it, so the wedge says the same as before: R stays R)
  const kept = doc.bonds.get(doc.adj.get(id)![0])!, start = doc.atoms.get(kept.a1 === id ? kept.a2 : kept.a1)!;
  const turned = (k: number, b: Bond, along: Vec) => (dir: Vec): Vec => {
    const u = norm(along), other = mirrored(dir, u);
    return !wedged(b) || next[k].length !== 2 || (u.x * dir.y - u.y * dir.x) * (here === 0 ? out : -out) > 0 ? dir : other;
  };
  let from = here;
  for (const to of chain) { grow(from, to, next[from].find((x) => x.to === to)!.order, from === here ? turned(here, kept, sub(a, start)) : undefined); from = to; }
  // then the side of the structure past it, turned to carry on from its last atom
  // (the atom map and number the label carries are its first atom's, the C of CONH, as a file writes it: it goes
  // there, not to whichever end the chain was grown from)
  if (here !== 0 && ids[0] !== undefined && ids[0] !== id) {
    const { mapNo, ownNumber, atomNumber, showNumber, numberLabel } = a;
    doc.updateAtom(id, { mapNo: undefined, ownNumber: undefined, atomNumber: undefined, showNumber: undefined, numberLabel: undefined });
    doc.updateAtom(ids[0], { mapNo, ownNumber, atomNumber, showNumber, numberLabel });
  }
  const end = doc.atoms.get(ids[far])!, dir = turned(far, bond, sub(end, doc.neighbors(end.id)[0]))(clearDir(doc, end, sproutDir(doc, end.id, bond.order), side, was, a, length));
  keepChairs(doc, side, () => moveRigid(doc, side, was, turnTo(dir, was, a), sub(add(end, mul(dir, length)), was)));
  const { id: _id, a1: _a1, a2: _a2, ...rest } = structuredClone(bond);
  // (the character of the label it met is gone with the label)
  if (bond.a1 === id) { delete rest.beginAttach; doc.addBond(end.id, near, bond.order, bond.display, rest); } else { delete rest.endAttach; doc.addBond(near, end.id, bond.order, bond.display, rest); }
  // (said once the bond taken off above is back, so a label joined to this one has both of its own)
  keepBridgeReadings(doc, readings, { from: id, to: end.id });
  // and what is on the chain, the O of CONH, in the room left beside it
  for (const k of queue) for (const { to, order } of next[k]) {
    if (ids[to] === undefined) grow(k, to, order);
    else if (k < to && !doc.bondBetween(ids[k], ids[to])) doc.addBond(ids[k], ids[to], order, 'solid', extra);
  }
  for (const [k, b] of [[here, kept], [far, bond]] as const) {
    const now = doc.bondBetween(ids[k], b.a1 === id ? b.a2 : b.a1)!;
    if (wedged(b)) keepWedge(doc, link, out, ids, k, now);
    // (a plain bold or hashed bond read for the atom past it, which the atom drawn out here would now take: started at that one)
    else if (said.get(b.id)!.of !== id && now.a1 === ids[k] && stereoAnchor(doc, now) === ids[k]) doc.updateBond(now.id, { a1: now.a2, a2: now.a1, beginAttach: now.endAttach, endAttach: now.beginAttach });
  }
  // (its stereo group goes to the atom that is the stereocentre)
  const centre = ids[laterCentre(link) ?? 0];
  if (group && centre !== id) { doc.updateAtom(id, { enhStereo: undefined }); doc.updateAtom(centre, { enhStereo: group }); }
  tookPlace(doc, a, ids);
  if (brackets) drawIn(doc, brackets, a, ids, bond);
  followBrackets(doc, brackets);
  return ids;
}

/** A label with one bond, at the `end` of its text it is at, given the bond it lost: to an atom where that went (`lost`, from the label), else across from the other. Returns that atom. */
function capped(doc: Doc, id: number, end: 'L' | 'R', went?: Vec): { cap: Atom; lost: Bond; far: Atom } {
  const a = doc.atoms.get(id)!, [b] = endBonds(doc, a), far = doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!;
  const to = went ?? sub(a, far), cap = doc.addAtom(a.x + to.x, a.y + to.y, 6);
  return { cap, far, lost: doc.addBond(id, cap.id, 1, 'solid', { beginEnd: `${end === 'L' ? 'R' : 'L'}:${a.label}` }) };
}

/**
 * Whether a label with one of its two bonds lost, read from its first atom as with any one bond, says another molecule than it is: CO2 with only the bond at
 * its O left is a formate, not an acid. `end`: which end of its text the bond it has is at.
 */
export const cutSaysOther = (doc: Doc, a: Atom, end: 'L' | 'R'): boolean => readFromEnd(doc, a, end) === false;

/** The end of its text the one bond of a label is at as it is read, from its first atom. Undefined for a label that isn't read by its ends. */
export const endOfOne = (doc: Doc, a: Atom): 'L' | 'R' | undefined => (endBonds(doc, a).length === 1 ? (['L', 'R'] as const).find((end) => readFromEnd(doc, a, end)) : undefined);

/** Whether a label with one bond, at this end of its text, is read as what it is there. Undefined where it has no two ends. */
function readFromEnd(doc: Doc, a: Atom, end: 'L' | 'R'): boolean | undefined {
  // (without its charge or radical, and a hydrogen or dative bond on it, which change nothing of which end is which)
  const [b] = endBonds(doc, a), bare = { charge: 0, radical: undefined }, one = atomLabelGraph({ ...a, ...bare }), part = new Doc();
  let fits: boolean | undefined;
  part.bulk(() => {
    for (const x of [b.a1, b.a2]) { const p = doc.atoms.get(x)!; part.addAtom(p.x, p.y, p.z, { ...structuredClone(p), ...(x === a.id ? bare : {}) }); }
    part.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b));
    part.reserveIds(doc.idMark);
    const { lost } = capped(part, a.id, end), link = labelBridge(part, part.atoms.get(a.id));
    // (the hydrogens left out: an end's own depend on its bonds)
    const met = (g: MiniGraph, k: number) => groupText({ ...g, atoms: g.atoms.map((x) => ({ ...x, hCount: undefined })) }, -1, k, 0);
    if (!link?.at || !one) return;
    const at = link.second === lost.id ? 0 : link.at;
    // (a mass number, a map number and the like are its first atom's, the bond at another that reads the same, NHNH)
    fits = met(link.graph, at) === met(one, 0) && (!at || !(a.isotope || a.mapNo !== undefined || a.ownNumber || a.atomNumber));
  });
  return fits;
}

/**
 * Draw out such a label, with hydrogens in place of the bond it lost: the atoms it became, none where its text says the same or it can't be drawn out. One with a
 * wedge is drawn out in any case, as one bond fewer leaves nothing for its groups to be seen by. `went`: where the lost bond went, from the label. Call inside an edit.
 */
export function drawOutCut(doc: Doc, id: number, end: 'L' | 'R', went?: Vec): number[] {
  // (a hydrogen or dative bond on it would have to follow one of the atoms, which the drawing doesn't say)
  const wedged = doc.adj.get(id)!.some((b) => wedgeEnd(doc, doc.bonds.get(b)!)?.at === id);
  // (nor one whose wedge is read by where the lost bond went, which isn't known)
  if (doc.adj.get(id)!.length > 1 || !(wedged || cutSaysOther(doc, doc.atoms.get(id)!, end)) || (wedged && !went)) return [];
  const { cap, far } = capped(doc, id, end, went), a = doc.atoms.get(id)!, { isotope } = a, g = labelBridge(doc, a)?.graph;
  // (its mass number is one of its atoms')
  const marked = isotope && g ? labelIsotopeAtom(a.label!, a.z, g.atoms.map((x) => x.z), isotope) : -1;
  if (marked >= 0) doc.updateAtom(id, { isotope: 0 });
  const ids = expandBetween(doc, id, far.id);
  if (marked >= 0) doc.updateAtom(ids.length ? ids[marked] : id, { isotope });
  doc.removeAtom(cap.id);
  if (ids.length) clearOf(doc, id, ids, far);
  return ids;
}

/** Turn the atoms a label became round the one that stayed, where they came out on others: the atom whose bond was erased may still be there. */
function clearOf(doc: Doc, id: number, ids: readonly number[], far: Vec): void {
  const made = ids.filter((x) => x !== id), own = new Set(ids), at = doc.atoms.get(id)!, near = 0.5 * doc.style.bondLength;
  // (a wedge at it is read by the way its groups lie round it)
  if (doc.adj.get(id)!.some((b) => isWedge(doc.bonds.get(b)!.display))) return;
  const was = made.map((x) => sub(doc.atoms.get(x)!, at)), spin = (p: Vec, t: number): Vec => ({ x: at.x + p.x * Math.cos(t) - p.y * Math.sin(t), y: at.y + p.x * Math.sin(t) + p.y * Math.cos(t) });
  const met = (t: number) => was.reduce((n, p) => { const q = spin(p, t); return n + [...doc.atomsNear(q, near)].filter((x) => !own.has(x.id)).length + (dist(q, far) < near ? 1 : 0); }, 0);
  const turns = [0, 120, -120, 60, -60, 90, -90].map((d) => d * Math.PI / 180), best = turns.reduce((p, q) => (met(q) < met(p) ? q : p));
  if (!best) return;
  const brackets = bracketedCopy(doc, doc.fragmentOf(id));
  moveRigid(doc, made, at, best, { x: 0, y: 0 });
  followBrackets(doc, brackets);
}

/**
 * A wedge that went from the label, now from its atom `k`: swapped for the other kind where the atoms drawn out lie round that atom
 * the other way than in a saved file (alongLink), so it says the same as before.
 */
function keepWedge(doc: Doc, link: LabelBridge, out: 1 | -1, ids: readonly number[], k: number, wedge: Bond): void {
  const other = turnedDisplay(wedge.display), at = doc.atoms.get(ids[k])!, laid = alongLink(link.graph, link.at!, out);
  const inside = link.graph.bonds.flatMap((b) => (b.a === k ? [b.b] : b.b === k ? [b.a] : []));
  if (other === wedge.display || inside.length < 2) return;
  // (angles counterclockwise as the page shows them, whose y runs down)
  const seen = (q: Vec) => Math.atan2(at.y - q.y, q.x - at.x);
  const drawn = inside.map((j) => seen(doc.atoms.get(ids[j])!)), saved = inside.map((j) => Math.atan2(laid[j][1] - laid[k][1], laid[j][0] - laid[k][0]));
  // (with three bonds the wedge's own place counts; with four it is the three others seen past it that do)
  if (inside.length === 2) { drawn.push(seen(doc.atoms.get(wedge.a1 === ids[k] ? wedge.a2 : wedge.a1)!)); saved.push(k === 0 ? Math.PI : 0); }
  const round = ([p, q, r]: number[]) => { const turn = (x: number) => (((x - p) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); return turn(q) < turn(r); };
  if (round(drawn) !== round(saved)) doc.updateBond(wedge.id, { display: other });
}

/** `dir` on the other side of the line along `u`. */
const mirrored = (dir: Vec, u: Vec): Vec => { const t = 2 * (dir.x * u.x + dir.y * u.y); return { x: t * u.x - dir.x, y: t * u.y - dir.y }; };

/**
 * The atoms a label became, put in the copy of the drawing before (bracketedCopy) all but where the label was: a repeat
 * unit drawn as one label is all of them, so its brackets go round them all.
 */
function drawIn(doc: Doc, before: Doc, a: Atom, ids: readonly number[], bond: Bond): void {
  const made = new Set(ids), tiny = 1e-4 * doc.style.bondLength;
  before.bulk(() => {
    before.removeBond(bond.id);
    ids.forEach((id, k) => { if (id !== a.id) { const { x: _x, y: _y, ...rest } = structuredClone(doc.atoms.get(id)!); before.addAtom(a.x + tiny * (k + 1), a.y, rest.z, rest); } });
    for (const b of doc.bonds.values()) if ((made.has(b.a1) || made.has(b.a2)) && !before.bondBetween(b.a1, b.a2)) before.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b));
  });
}

/** The turn that has the bond from `was` back to the label at `a` point back along `dir`. */
const turnTo = (dir: Vec, was: Vec, a: Vec): number => angleOf(mul(dir, -1)) - angleOf(sub(a, was));

/** `dir`, or its mirror image about the bond before it where the side moved there lies clearer of the rest. */
function clearDir(doc: Doc, end: Atom, dir: Vec, side: ReadonlySet<number>, was: Vec, a: Vec, length: number): Vec {
  const before = doc.neighbors(end.id)[0];
  if (!before) return dir;
  const other = mirrored(dir, norm(sub(end, before)));
  const near = 0.7 * doc.style.bondLength;
  const met = (d: Vec): number => {
    const turn = turnTo(d, was, a), c = Math.cos(turn), s = Math.sin(turn), to = add(end, mul(d, length));
    let n = 0;
    for (const id of side) {
      const p = sub(doc.atoms.get(id)!, was), at = { x: to.x + p.x * c - p.y * s, y: to.y + p.x * s + p.y * c };
      for (const q of doc.atomsNear(at, near)) if (!side.has(q.id)) n++;
    }
    return n;
  };
  return met(other) < met(dir) ? other : dir;
}
