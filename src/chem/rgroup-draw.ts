// R groups drawn rather than typed (the R-Group Table's pencil): a group drawn out from one attachment
// point (a wavy line on the end of a bond), put on a core in place of its R label. The atom the R label
// was on becomes the group's first atom, so what names it (a repeat unit, a multicenter point) still does.

import { nudgeOver } from './atom-place';
import { copyCrossing, enhancedGroupsFor, usedStereoGroups, outsideValence, type Atom, type Bond, type Contents, type Doc } from '../model';
import { ACS_1996 } from '../style';
import { structureDoc } from '../sheet/structure-doc';
import { atomLabelGraph, isGenericLabel, linkRead, type MiniGraph } from './labels';
import { addChiralFlag, flagOwners, isChiralFlag, structureFlag, type ChiralFlag } from './chiral-flag';
import { labelBridge } from './diatomic-bridge';
import { keepLabelEnds } from './label-ends';
import { hasImplicitH, implicitHydrogens } from './elements';
import { configurationShown } from './shown-configuration';
import { bracketRegions, PLACE_FIELDS } from './polymer';
import { stereocentresWithLabels } from './stereo';
import { maxOf } from '../io/min-max';

/** A group drawn out from an attachment point, and what the table shows for it: its drawing, or `text` (4-MeOC6H4) when given. */
export interface DrawnGroup { drawing: Contents; text?: string }

/** What an R group is in one compound: typed as an atom label is (Me, OMe, H), or drawn. */
export type GroupValue = string | DrawnGroup;

export const isDrawnGroup = (v: unknown): v is DrawnGroup => typeof v === 'object' && v !== null && 'drawing' in v;

/** The group as text: what was typed, or a drawn one's own text ('' when it shows its drawing). */
export const groupText = (v: GroupValue): string => (isDrawnGroup(v) ? v.text ?? '' : v);

/** Whether the group is given at all. */
export const groupGiven = (v: GroupValue): boolean => isDrawnGroup(v) || !!v;

/** The most atoms a label is drawn out to when a group in it was drawn (CO2R, NHCOR, OCH2CH2R). */
const OPEN_MAX = 24;

const other = (b: Bond, id: number): number => (b.a1 === id ? b.a2 : b.a1);
const bondsOf = (doc: Doc, id: number): Bond[] => (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!);

/** The start of a drawing: an attachment point on the end of a bond, its other end a CH3 or the group typed so far. */
export function attachmentStart(style: Doc['style'], label = ''): Contents {
  const d = structureDoc({ atoms: [], bonds: [], captions: [], arrows: [], shapes: [] }, style);
  d.bulk(() => addStart(d, label));
  return d.contents();
}

function addStart(d: Doc, label = ''): void {
  const point = d.addAtom(0, 0, 0, { attach: 'Wavy' });
  const first = d.addAtom(d.style.bondLength, 0, label === 'H' ? 1 : 6, label && label !== 'H' ? { label } : {});
  d.addBond(point.id, first.id);
}

/** Take everything out of the drawing of a group and start again from an attachment point: one step to undo. */
export function restartGroup(d: Doc): void {
  d.edit('Clear', () => {
    for (const id of [...d.atoms.keys()]) d.removeAtom(id);
    for (const id of [...d.captions.keys()]) d.removeCaption(id);
    for (const id of [...d.arrows.keys()]) d.removeArrow(id);
    for (const id of [...d.shapes.keys()]) d.removeShape(id);
    addStart(d);
  });
}

/** A drawn group's attachment point, the bond from it and the group's first atom, or what is wrong with the drawing. */
function anchor(d: Doc): { point: Atom; bond: Bond; first: Atom } | string {
  const points = [...d.atoms.values()].filter((a) => a.attach);
  if (!points.length) return 'The attachment point (the wavy line) is missing. Clear starts again from one.';
  if (points.length > 1) return `Draw the group from one attachment point (this drawing has ${points.length}).`;
  const point = points[0], bonds = bondsOf(d, point.id);
  if (bonds.length !== 1) return bonds.length ? 'The attachment point has more than one bond. Draw the group from the other end of its bond.' : 'The group is not bonded to the attachment point.';
  const first = d.atoms.get(other(bonds[0], point.id))!;
  if (first.multi) return 'Bond the attachment point to an atom, not to the middle of a ring.';
  if (d.fragmentOf(point.id).size !== d.atoms.size) return 'Draw one group, with all its atoms bonded together.';
  if (bracketRegions(d).length) return 'Draw the group without brackets: repeat units inside a drawn group are not counted.';
  return { point, bond: bonds[0], first };
}

/** What is wrong with a drawing as an R group, or null. */
export function drawnGroupProblem(drawing: Contents): string | null {
  const a = anchor(structureDoc(drawing, ACS_1996));
  return typeof a === 'string' ? a : null;
}

/** An atom whose charge a symbol beside it showed, with the charge in its label: the symbols are left behind (one whose label has the sign typed in it, N+H3, shows it already). */
const chargeInLabel = <T extends Partial<Atom>>(a: T): T => { if (!a.hideCharge || /[+−⁺⁻]|-$/.test(a.label ?? '')) return a; const { hideCharge: _, ...rest } = a; return rest as T; };

/**
 * Only the structure of a drawing: its atoms and bonds, and the chiral flag drawn beside it, which
 * says what its wedges mean (text, arrows and other shapes beside it are no part of a group).
 */
export function groupOnly(drawing: Contents): Contents {
  const flags = drawing.shapes.filter(isChiralFlag);
  // (one that is hidden, or left beside it and nobody's, is no flag of it)
  const own = flags.length ? new Set([...flagOwners(structureDoc({ ...drawing, shapes: flags }, ACS_1996)).values()].map((s) => s.id)) : null;
  return { atoms: drawing.atoms.map(chargeInLabel), bonds: drawing.bonds, captions: [], arrows: [], shapes: flags.filter((s) => own!.has(s.id)) };
}

/** The chiral flag of a drawn group ('Absolute', 'Relative' or 'Racemic'), where it has one. */
export function groupFlag(group: DrawnGroup): ChiralFlag | undefined {
  const s = group.drawing.shapes.find(isChiralFlag);
  return s?.symbol as ChiralFlag | undefined;
}

/** Fields that tie an atom to one place (its group, alt text, map number…): left off copies. */
export const OWN_FIELDS = [...PLACE_FIELDS, 'piece', 'ole', 'cdxInner', 'focal', 'stack', 'turnMorph'] as const;

/** A double bond with a group on both ends whose E or Z nobody drew: crossed (drawn wavy), either one. */
function eitherWay(doc: Doc, b: Bond | undefined): void {
  if (b?.order === 2 && b.display === 'solid' && doc.degree(b.a1) > 1 && doc.degree(b.a2) > 1) doc.updateBond(b.id, { display: 'wavy' });
}

const plainBond = (b: Bond): boolean => b.display === 'solid';

/** The numbers of bonds an atom with no charge has, for the elements a group may start with; its label shows its hydrogens, so a phosphorus or sulfur has one of these. */
const BONDS_OF: Readonly<Record<number, readonly number[]>> = { 1: [1], 5: [3], 7: [3], 8: [2], 9: [1], 14: [4], 15: [3, 5], 16: [2, 4, 6], 17: [1], 34: [2, 4, 6], 35: [1], 53: [1] };
/**
 * Whether the atom a label is bonded by (CF3, CH3, Ph, the O of OMe, the N of NMe2 or NO2) would have more bonds than it takes, with bonds of these
 * orders in all to the core, and to what is drawn on it (`drawn`). One that is no carbon can be a link between single bonds (not `multiple`), O2 or NHCO,
 * whose far end holds the other: not where every other atom has all its bonds, OMe or NMe2.
 */
function labelOverfull(a: Atom, orders: number, multiple: boolean, drawn: number): boolean {
  const own = (g: MiniGraph) => g.bonds.filter((b) => b.a === 0 || b.b === 0);
  const sum = (g: MiniGraph) => own(g).reduce((t, b) => t + b.order, 0);
  const g = atomLabelGraph(a), c = g?.atoms[0];
  if (!g || !c || c.dummy) return false;
  if (c.z === 6) return (c.aromatic ? 3 : sum(g)) + (c.hCount ?? 0) + Math.abs(c.charge) + orders + drawn > 4;
  orders += drawn;
  // (read with those bonds, as N2 and NH are: =N2 is a diazo group's, and =NH an imine's)
  const h = atomLabelGraph(a, orders), x = h?.atoms[0], most = x && BONDS_OF[x.z];
  if (!h || !x || x.dummy || x.aromatic || !most) return false;
  // (a link, NHCO, OCMe2 or OSO2, is one that reads with a bond at each end)
  if (!multiple && a.label && h.atoms.length > 1 && linkRead(a.label)) return false;
  // (the charge typed in it, or set on the atom)
  const q = x.charge || a.charge || 0, n = sum(h) + (x.hCount ?? 0) + orders, top = most[most.length - 1];
  if (x.z === 5) return n > 3 - q;
  if (x.z === 7 || x.z === 8) return n > (x.z === 7 && !q && own(h).some((b) => b.order === 2 && h.atoms[b.a || b.b].z === 8) ? 5 : top + q);
  if (q) return false;
  // (a bare P or S takes its hydrogens)
  return n > top || (h.atoms.length > 1 && !most.includes(n));
}

/** The middle angle of the widest gap between `taken` angles. */
function openAngle(taken: readonly number[], at = 0.5): number {
  if (!taken.length) return 0;
  const TAU = 2 * Math.PI, s = taken.map((t) => ((t % TAU) + TAU) % TAU).sort((p, q) => p - q);
  let best = s[0], size = -1;
  s.forEach((t, i) => { const gap = (i + 1 < s.length ? s[i + 1] : s[0] + TAU) - t; if (gap > size + 1e-9) { size = gap; best = t; } });
  return best + size * at;
}

/** A drawn group put on a core: its atoms there, and the chiral flag it was drawn with. */
export interface PutGroup { atoms: ReadonlySet<number>; flag?: ChiralFlag }

/**
 * Say in a compound what the chiral flags its groups were drawn with say of their stereocenters. A flag speaks for a whole
 * structure, so the compound gets one only where that is what each part says: one group alone shows a configuration, or all
 * that do are drawn Abs. Otherwise each flagged group's own centers are marked with it (Rac: an AND group of their own, Rel: an
 * OR group, Abs: absolute), so no flag speaks for the core's centers or another group's. `core`: the flag the core's structures
 * have, by their atoms, which the compound keeps.
 */
export function settleGroupFlags(doc: Doc, groups: readonly PutGroup[], core: ReadonlyMap<number, { flag: ChiralFlag }> = new Map()): void {
  if (!groups.some((g) => g.flag)) return;
  const done = new Set<number>();
  for (const { atoms } of groups) {
    const first = [...atoms].find((x) => doc.atoms.has(x));
    if (first === undefined || done.has(first)) continue;
    const whole = doc.fragmentOf(first);
    for (const x of whole) done.add(x);
    const here = groups.filter((g) => [...g.atoms].some((x) => whole.has(x)));
    if (!here.some((g) => g.flag)) continue;
    const shown = configurationShown(doc, whole), grafted = new Set(here.flatMap((g) => [...g.atoms]));
    let own = structureFlag(doc, whole)?.symbol as ChiralFlag | undefined;
    if (!own) for (const x of whole) { own = core.get(x)?.flag; if (own) break; }
    const says = here.filter((g) => [...g.atoms].some((x) => shown.has(x))), flags = new Set((says.length ? says : here).map((g) => g.flag));
    const alone = ![...shown].some((x) => !grafted.has(x)) && flags.size === 1 && (says.length < 2 || flags.has('Absolute'));
    if (!own && alone) { addChiralFlag(doc, [...whole], [...flags][0]!); continue; }
    const centers = stereocentresWithLabels(doc, whole);
    for (const g of says) {
      if (!g.flag || (g.flag === own && own === 'Absolute')) continue;
      const type = g.flag === 'Absolute' ? 'abs' as const : g.flag === 'Racemic' ? 'and' as const : 'or' as const;
      let group: number | undefined;
      for (const x of g.atoms) {
        if (!shown.has(x) || !centers.has(x) || doc.atoms.get(x)?.enhStereo) continue;
        if (type !== 'abs') group ??= maxOf([0, ...usedStereoGroups(doc)[type]]) + 1;
        doc.updateAtom(x, { enhStereo: type === 'abs' ? { type } : { type, group } });
      }
    }
  }
}

/**
 * Put a drawn group in place of the R label on atom `id` of `doc`, inside an edit: turned to point away from
 * the core, at the core's bond length. False, with nothing changed, when it can't be: a drawing that is no one
 * group, wedges on both sides of the one bond, which can't say both centers' configurations, or a double bond
 * to an atom of the core with no hydrogen left for it, or from the core to such an atom of the group. `groups`, when
 * given, gets what was put on, for settleGroupFlags once the last group is.
 */
export function graftGroup(doc: Doc, id: number, group: DrawnGroup, bondLength: number, groups?: PutGroup[]): boolean {
  const a = doc.atoms.get(id);
  const g = structureDoc(group.drawing, doc.style);
  const at = anchor(g);
  if (!a || a.multi || typeof at === 'string') return false;
  const { point, first, bond } = at;
  const core = bondsOf(doc, id);
  const special = !plainBond(bond) || bond.order !== 1;
  if (special && core.length !== 1) return false;
  const joint = core.length === 1 ? core[0] : null;
  if (joint && !plainBond(bond) && !plainBond(joint)) return false;
  if (joint && bond.order > joint.order) {
    const far = doc.atoms.get(other(joint, id))!;
    if (!far.label && !far.multi && hasImplicitH(far.z) && implicitHydrogens(far.z, doc.valenceSum(far.id), far.charge) < bond.order - joint.order) return false;
  }
  // (a bond to a metal, a hydrogen bond and the like take no hydrogen)
  const extra = core.reduce((t, b) => t + (outsideValence(b) ? 0 : b.order), 0) - bond.order;
  if (extra > 0 && first.label && labelOverfull(first, bond.order + extra, core.length === 1 && core[0].order > 1, g.valenceSum(first.id) - bond.order)) return false;
  if (core.length && extra > 0 && !first.label && hasImplicitH(first.z) && implicitHydrogens(first.z, g.valenceSum(first.id), first.charge) < extra) return false;
  // the way out: from the atoms the core bonds it by
  let dx = 0, dy = 0;
  for (const b of core) {
    const o = doc.atoms.get(other(b, id))!, d = Math.hypot(a.x - o.x, a.y - o.y) || 1;
    dx += (a.x - o.x) / d; dy += (a.y - o.y) / d;
  }
  const out = Math.hypot(dx, dy) > 1e-6 ? Math.atan2(dy, dx) : openAngle(core.map((b) => { const o = doc.atoms.get(other(b, id))!; return Math.atan2(o.y - a.y, o.x - a.x); }));
  const own = Math.hypot(first.x - point.x, first.y - point.y);
  const lens = [...g.bonds.values()].filter((b) => !g.atoms.get(b.a1)!.multi && !g.atoms.get(b.a2)!.multi).map((b) => { const p = g.atoms.get(b.a1)!, q = g.atoms.get(b.a2)!; return Math.hypot(p.x - q.x, p.y - q.y); }).filter((l) => l > 1e-6).sort((p, q) => p - q);
  const k = bondLength / (lens[lens.length >> 1] ?? bondLength);
  const turn = out - (own > 1e-6 ? Math.atan2(first.y - point.y, first.x - point.x) : 0);
  const c = Math.cos(turn) * k, s = Math.sin(turn) * k;
  const place = (p: { x: number; y: number }) => ({ x: a.x + (p.x - first.x) * c - (p.y - first.y) * s, y: a.y + (p.x - first.x) * s + (p.y - first.y) * c });
  // (none of the R label's own reading, charge or marks: the drawing says what the atom is)
  const bare = (x: Atom): Partial<Atom> => {
    const { id: _id, x: _x, y: _y, xyz: _xyz, ...rest } = structuredClone(x);
    for (const f of OWN_FIELDS) delete (rest as Record<string, unknown>)[f];
    return { ...chargeInLabel(rest), ...nudgeOver(x, place) };
  };
  const { x: ax, y: ay } = a, kept = doc.adj.get(id)?.length ? core : [];
  const ids = new Map<number, number>([[first.id, id]]);
  // (its &1 or or1 is no center of the core's &1: numbered apart, as a pasted structure's is)
  const stereo = enhancedGroupsFor([...doc.atoms.values()].filter((x) => x !== a), [...g.atoms.values()].map((x) => x.enhStereo));
  const numbered = (x: Atom): Partial<Atom> => (x.enhStereo && x.enhStereo.type !== 'abs' ? { enhStereo: { ...x.enhStereo, group: stereo(x.enhStereo.type, x.enhStereo.group ?? 1) } } : {});
  const blank = Object.fromEntries(Object.keys(a).filter((f) => !['id', 'x', 'y', 'enhStereo'].includes(f)).map((f) => [f, undefined])) as Partial<Atom>;
  doc.updateAtom(id, { ...blank, label: null, charge: 0, isotope: 0, just: 'auto', z: 6, enhStereo: undefined, ...bare(first), ...numbered(first), x: ax, y: ay });
  const rest = [...g.atoms.values()].filter((x) => x !== point && x !== first).sort((p, q) => Number(!!p.multi) - Number(!!q.multi));
  for (const x of rest) {
    const p = place(x), { z, ...more } = bare(x);
    ids.set(x.id, doc.addAtom(p.x, p.y, z, {
      ...more,
      ...numbered(x),
      ...(x.multi ? { multi: x.multi.flatMap((m) => ids.get(m) ?? []) } : {}),
      ...(x.ringOf ? { ringOf: x.ringOf.flatMap((m) => ids.get(m) ?? []) } : {}),
    }).id);
  }
  const bonds = new Map<number, number>();
  for (const b of g.bonds.values()) {
    if (b === bond) continue;
    const { id: _id, a1, a2, order, display, ...more } = structuredClone(b);
    bonds.set(b.id, doc.addBond(ids.get(a1)!, ids.get(a2)!, order, display, more).id);
  }
  copyCrossing(doc, g.bonds.values(), bonds);
  // the one bond both were drawn with: the core's, unless the group's says more (=O, a wedge from its first atom)
  if (special && joint && kept.length) {
    const far = other(joint, id), { id: _id, a1, a2: _a2, order, display, ...more } = structuredClone(bond);
    // (a wedge is drawn on a single bond only: what a double bond has at its ends is no center it could show)
    if (!plainBond(bond) && joint.order <= order) {
      doc.removeBond(joint.id);
      doc.addBond(a1 === point.id ? far : id, a1 === point.id ? id : far, order, display, { ...more, id: joint.id });
    } else if (order > joint.order) doc.updateBond(joint.id, { order, display: 'solid' });
  }
  // (turned with the group, its CO2 or CONH still has each bond at the end it was drawn at)
  const before = new Map<string, Atom | Bond>();
  for (const [from, to] of [...ids, ...(joint ? [[point.id, other(joint, id)]] : [])]) { const p = g.atoms.get(from)!, now = doc.atoms.get(to); if (now && !p.multi) before.set(`a${to}`, { ...now, x: p.x, y: p.y }); }
  const now = joint && doc.bonds.get(joint.id);
  if (now) before.set(`b${now.id}`, { ...now, beginAttach: undefined, endAttach: undefined, [now.a1 === id ? 'beginAttach' : 'endAttach']: bond.a1 === first.id ? bond.beginAttach : bond.endAttach });
  const ownAtoms = new Set(ids.values());
  if (!joint && core.length) ownAtoms.delete(id);
  keepLabelEnds(doc, before, (x) => ownAtoms.has(x));
  // (the flag drawn beside the group says what its wedges mean: settled once every group is on, so that it is the same
  // whichever was put on first)
  const put: PutGroup = { atoms: new Set([id, ...[...ids.values()].filter((x) => doc.atoms.has(x))]), flag: groupFlag(group) };
  if (groups) groups.push(put);
  else settleGroupFlags(doc, [put]);
  // (drawn apart from the core, the group says nothing of E or Z at the bond between them)
  if (joint) eitherWay(doc, doc.bondBetween(id, other(joint, id)));
  return true;
}

/** A label's atoms when it can be drawn out with the R groups in it as atoms of their own (OR1, CO2R, NR2): a small tree, joined by its first atom. */
function openable(doc: Doc, a: Atom): MiniGraph | null {
  if (!a.label || a.multi || a.group || a.isotope || a.radical || isGenericLabel(a.label)) return null;
  const bonds = bondsOf(doc, a.id);
  if (bonds.some((b) => (b.a1 === a.id ? b.beginAttach : b.endAttach) !== undefined || outsideValence(b))) return null;
  const sum = bonds.reduce((t, b) => t + b.order, 0);
  if (!Number.isInteger(sum) || (bonds.length > 1 && labelBridge(doc, a))) return null;
  const g = atomLabelGraph(a, sum, bonds.length);
  if (!g || g.atoms.length > OPEN_MAX || g.bonds.length !== g.atoms.length - 1) return null;
  if (g.atoms.some((x) => x.aromatic || x.chiral || x.dbl || (x.dummy && !x.generic)) || g.bonds.some((b) => !Number.isInteger(b.order))) return null;
  // (all one piece)
  const seen = new Set([0]);
  for (let n = 0; n < g.atoms.length; n++) for (const b of g.bonds) { if (seen.has(b.a)) seen.add(b.b); else if (seen.has(b.b)) seen.add(b.a); }
  if (seen.size !== g.atoms.length) return null;
  // (each atom, drawn plain, has the hydrogens the label writes on it, or none can be told apart)
  const charge = (k: number) => g.atoms[k].charge + (k === 0 ? a.charge : 0);
  for (const [k, x] of g.atoms.entries()) {
    if (x.dummy || x.hCount === undefined) continue;
    const used = g.bonds.reduce((t, b) => t + (b.a === k || b.b === k ? b.order : 0), k === 0 ? sum : 0);
    if ((hasImplicitH(x.z) ? implicitHydrogens(x.z, used, charge(k)) : 0) !== x.hCount) return null;
  }
  return g;
}

/** Draw a label out in place as plain atoms, its R groups labels of their own, whose atoms it gives. Null, with nothing changed, when it can't be. Inside an edit. */
export function openLabel(doc: Doc, id: number, bondLength: number): number[] | null {
  const a = doc.atoms.get(id), g = a && openable(doc, a);
  if (!a || !g) return null;
  const near = g.atoms.map(() => [] as { to: number; order: number }[]);
  for (const b of g.bonds) { near[b.a].push({ to: b.b, order: b.order }); near[b.b].push({ to: b.a, order: b.order }); }
  const own = (k: number, charge = 0): Partial<Atom> & { z: number } => {
    const x = g.atoms[k];
    return { z: x.dummy ? 6 : x.z, label: x.dummy ? x.generic! : null, charge: x.charge + charge, isotope: x.iso ?? 0 };
  };
  doc.updateAtom(id, { ...own(0, a.charge), fileLabel: undefined, hByRule: undefined, cdxInner: undefined, labelMarks: undefined, supDigits: undefined });
  const ids = new Map([[0, id]]), todo = [0];
  while (todo.length) {
    const k = todo.shift()!, at = doc.atoms.get(ids.get(k)!)!;
    const taken = doc.neighbors(at.id).map((o) => Math.atan2(o.y - at.y, o.x - at.x));
    const next = near[k].filter((n) => !ids.has(n.to));
    // (one group zigzags on at 120°, as a chain is drawn; more share out the open side)
    const angles = next.map((_, i) => (next.length === 1 && taken.length === 1 ? taken[0] + ((ids.size % 2 ? 2 : -2) * Math.PI) / 3 : taken.length ? openAngle(taken, (i + 1) / (next.length + 1)) : (i * 2 * Math.PI) / next.length));
    next.forEach((n, i) => {
      const { z, ...more } = own(n.to);
      const made = doc.addAtom(at.x + Math.cos(angles[i]) * bondLength, at.y + Math.sin(angles[i]) * bondLength, z, more);
      ids.set(n.to, made.id);
      doc.addBond(at.id, made.id, n.order);
      todo.push(n.to);
    });
  }
  // (a label's C=C says nothing of E or Z either)
  const made = new Set(ids.values());
  for (const b of [...made].flatMap((x) => bondsOf(doc, x))) eitherWay(doc, doc.bonds.get(b.id));
  return [...made].filter((x) => { const l = doc.atoms.get(x)!.label; return !!l && isGenericLabel(l); });
}

/** Whether a drawn group can take the place of an R group everywhere it is (`atoms`): alone as a label, or in one that can be drawn out (OR1, CO2R). */
export function canDrawGroup(doc: Doc, atoms: readonly number[]): boolean {
  return atoms.every((id) => { const a = doc.atoms.get(id); return !!a?.label && (isGenericLabel(a.label) || !!openable(doc, a)); });
}
