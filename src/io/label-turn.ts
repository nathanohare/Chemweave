// A label's text as ChemDraw has it where it is told to run left: written as drawn, MeO for OMe. The writer turns it so and the reader turns it back,
// both by the one rule here, so that a label neither is sure of is left as typed by both.

import { Doc, type Atom, type Bond, type Contents } from '../model';
import { labelBridge, leftOnPage, shownTurned } from '../chem/diatomic-bridge';
import { endOfBond, readAsTyped } from '../chem/label-ends';
import { arrowStart } from '../chem/label-sides';
import { labelIsotopeAtom } from '../chem/label-own-marks';
import { anyMarks } from '../chem/label-marks';
import { atomLabelGraph, labelBonds, labelSpec, layoutLabel, type LabelBond } from '../chem/labels';

/** A label with its marks (Atom.labelMarks), one for each character. */
export interface MarkedLabel { text: string; marks?: string }

/** A label as it is drawn running left, each mark with its character; null for one with no text to lay out, or with characters it doesn't show. */
function drawnLeft(z: number, { text, marks }: MarkedLabel, dirs: LabelBond[]): MarkedLabel | null {
  const spec = text.trim() ? labelSpec(z, text, 0, 0, 1, 1, false, false) : null;
  if (!spec) return null;
  const runs = layoutLabel({ ...spec, ...(marks !== undefined ? { marks } : {}) }, dirs, 10, (t, size) => t.length * size, 'left').runs, drawn = runs.map((r) => r.text).join('');
  if ([...drawn].sort().join('') !== [...text].sort().join('')) return null;
  if (marks === undefined) return { text: drawn };
  if (runs.some((r) => r.at === undefined)) return null;
  return { text: drawn, marks: runs.map((r) => [...r.text].map((_, k) => marks[r.at! + k] ?? '.').join('')).join('') };
}

/** A label turned round, CO2 as O2C, where turning that again gives the label; null for any other, which is written and read as it is. */
export function turnedRound(z: number, label: MarkedLabel, dirs: LabelBond[]): MarkedLabel | null {
  const turned = drawnLeft(z, label, dirs);
  return turned && turned.text !== label.text && drawnLeft(z, turned, dirs)?.text === label.text ? turned : null;
}

/**
 * Whether an earlier version may have written a label as typed where it runs left, CH(OH)CH2, and not as drawn: it turned letters and numbers only.
 * One turned here carries a tag that says so (TURNED_TAG).
 */
export const turnedLate = ({ text, marks }: MarkedLabel): boolean => !!marks || !/^[A-Za-z0-9]+$/.test(text);

/**
 * A label between two bonds as the label box gives it to type over: as it is shown, HNOC for a CONH turned round, so that CONH typed there is another label.
 * Null for one shown as typed, and for one whose text as shown is no group, HN(O)C.
 */
export function typedAsShown(doc: Doc, a: Atom): MarkedLabel | null {
  if (!a.label || a.stacked || leftOnPage(doc, a) === undefined || !shownTurned(doc, a)) return null;
  const shown = drawnLeft(a.z, { text: a.label, ...(a.labelMarks ? { marks: a.labelMarks } : {}) }, labelBonds(doc, a));
  return shown && shown.text !== a.label && leftOnPage(doc, { ...a, just: 'auto', label: shown.text }) !== undefined ? shown : null;
}

/**
 * Put what was typed in the label box, or in the Style panel, on a label shown turned round (`shown`, typedAsShown). Its text as it was, made bold or italic
 * say, it is the same label, which keeps its ends. Any other text is a new label (`type`), read as it was typed.
 */
export function typeOverShown(doc: Doc, id: number, shown: MarkedLabel | null, text: string, marks: string | undefined, type: () => void): void {
  const a = doc.atoms.get(id)!;
  if (!shown || text !== shown.text) {
    type();
    if (!shown || doc.atoms.get(id)!.label !== a.label) return;
    readAsTyped(doc, id);
    // (at the left of a ring, where a CO2 is shown O2C however it is typed: as typed, it is an O2C, shown CO2)
    const now = doc.atoms.get(id)!, turned = typedAsShown(doc, now);
    if (turned?.text !== shown.text) return;
    doc.updateAtom(id, { label: turned.text, labelMarks: turned.marks });
    readAsTyped(doc, id);
  } else if (marks !== undefined) {
    // (each mark to its character as typed)
    const runs = layoutLabel({ ...labelSpec(a.z, a.label, 0, 0, 1, 1, false, false)!, marks: a.labelMarks ?? '.'.repeat(a.label!.length) }, labelBonds(doc, a), 10, (t, size) => t.length * size, 'left').runs;
    const own = [...(a.labelMarks ?? '.'.repeat(a.label!.length))], from = runs.flatMap((r) => [...r.text].map((_, k) => r.at! + k));
    from.forEach((k, at) => { own[k] = marks[at] ?? '.'; });
    const now = own.join('');
    doc.updateAtom(id, { labelMarks: anyMarks(now) ? now : undefined });
  }
}

/** A label's atoms as read from one end of it, as text: each with its mass number, by how far along it is, and the orders of the bonds to it (a ring's left out: a phenyl's are 1½ here, and 1 and 2 by turns in a file). `gives`: those a dative bond starts from. */
function readFrom(atoms: readonly { z: number; iso?: number }[], bonds: readonly { a: number; b: number; order: number }[], from: number, gives: ReadonlySet<number | undefined>): string {
  const seen = new Set([from]), out: string[] = [];
  const inRing = (b: { a: number; b: number }): boolean => {
    const met = new Set([b.a]);
    // bounded: each atom is put in once
    for (const k of met) for (const x of bonds) if (x !== b && (x.a === k || x.b === k)) met.add(x.a === k ? x.b : x.a);
    return met.has(b.b);
  };
  const orders = new Map(bonds.map((b) => [b, inRing(b) ? 0 : b.order]));
  // bounded: each turn sees an atom for the first time
  for (let layer: { k: number; order: number }[] = [{ k: from, order: 0 }]; layer.length;) {
    out.push(layer.map(({ k, order }) => `${order}:${atoms[k].z}:${atoms[k].iso ?? 0}${gives.has(k) ? '>' : ''}`).sort().join());
    layer = layer.flatMap(({ k }) => bonds.flatMap((b) => {
      const to = b.a === k ? b.b : b.b === k ? b.a : -1;
      if (to < 0 || seen.has(to)) return [];
      seen.add(to);
      return [{ k: to, order: orders.get(b)! }];
    }));
  }
  return out.join('|');
}

/**
 * Whether what a file has at a bond (`has`, readFrom) is what the label says there. A mass number the file has on an atom that the label gives none is no
 * difference: the text can't say it, so the file's atom is the one to keep.
 */
function isSaid(has: string | undefined, says: string): boolean {
  if (has === says) return true;
  const layers = (x: string) => x.split('|').map((l) => l.split(',')), plain = (e: string) => e.replace(/:\d+(>?)$/, ':0$1'), p = has === undefined ? [] : layers(has), q = layers(says);
  return p.length === q.length && p.every((own, k) => {
    const left = [...own];
    // (those with a mass number first, each to the same)
    for (const e of [...q[k]].sort((u, v) => Number(plain(u) === u) - Number(plain(v) === v))) {
      const at = plain(e) === e ? left.findIndex((x) => plain(x) === e) : left.indexOf(e);
      if (at < 0) return false;
      left.splice(at, 1);
    }
    return !left.length;
  });
}

/** A label's dative bonds, each starting from one of its atoms. */
const givenOf = (doc: Doc, a: Atom): Bond[] => (doc.adj.get(a.id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => b.display === 'dative' && b.a1 === a.id);

/** What a label between two bonds has at the end each of them meets, by the bond: as it is read on the page (labelBridge). */
function endsRead(doc: Doc, a: Atom): Map<number, string> | null {
  const link = labelBridge(doc, a), first = link ? (doc.adj.get(a.id) ?? []).find((bid) => bid !== link.second && !['hydrogen', 'ionic', 'dative'].includes(doc.bonds.get(bid)!.display)) : undefined;
  if (!link || first === undefined) return null;
  const { graph, second, at } = link, iso = a.isotope && a.label ? labelIsotopeAtom(a.label, a.z, graph.atoms.map((m) => m.z), a.isotope) : -1, gives = new Set(givenOf(doc, a).map((b) => arrowStart(doc, b)));
  const atoms = graph.atoms.map((m, k) => ({ z: m.z, iso: m.iso || (k === iso ? a.isotope : 0) }));
  return new Map([[first, readFrom(atoms, graph.bonds, 0, gives)], [second, readFrom(atoms, graph.bonds, at, gives)]]);
}

/** What a label with one bond has at it. Null for one not read from its first atom. */
function endRead(doc: Doc, a: Atom): Map<number, string> | null {
  const [bid, more] = doc.adj.get(a.id) ?? [], b = doc.bonds.get(bid), g = b && more === undefined && !(b.a1 === a.id ? b.beginAttach : b.endAttach) ? atomLabelGraph(a) : null;
  return g ? new Map([[bid, readFrom(g.atoms, g.bonds, 0, new Set(givenOf(doc, a).map((x) => arrowStart(doc, x))))]]) : null;
}

const elements = (e: Element): Element[] => Array.from(e.childNodes).filter((k): k is Element => k.nodeType === 1);

const isPoint = (n: Element): boolean => n.nodeName === 'n' && n.getAttribute('NodeType') === 'ExternalConnectionPoint';

/** The connection points of the atoms inside a label, in their order. */
export function pointNodes(inner: Element): Element[] {
  const order = (inner.getAttribute('ConnectionOrder') ?? '').split(/\s+/), place = (n: Element) => { const at = order.indexOf(n.getAttribute('id') ?? ''); return at >= 0 ? at : Number(n.getAttribute('ExternalConnectionNum') ?? 0); };
  return elements(inner).filter(isPoint).sort((p, q) => place(p) - place(q));
}

/** A label's atoms as a file has them inside it: its connection points in their order, each with the bond from it and what that meets. `given`: which points are dative bonds'. Null where a point has no one atom. */
function pointsOf(inner: Element, given: readonly boolean[]): { point: Element; line: Element; side: 'B' | 'E'; meets: string }[] | null {
  const kids = elements(inner), nodes = kids.filter((k) => k.nodeName === 'n'), lines = kids.filter((k) => k.nodeName === 'b');
  const atoms = nodes.filter((n) => !isPoint(n)), index = new Map(atoms.map((n, k) => [n.getAttribute('id'), k]));
  const parts = atoms.map((n) => ({ z: Number(n.getAttribute('Element') ?? 6), iso: Number(n.getAttribute('Isotope') ?? 0) }));
  const bonds = lines.flatMap((b) => { const p = index.get(b.getAttribute('B')), q = index.get(b.getAttribute('E')); return p === undefined || q === undefined ? [] : [{ a: p, b: q, order: Number(b.getAttribute('Order') ?? 1) }]; });
  const out = pointNodes(inner).map((point) => {
    const id = point.getAttribute('id'), mine = lines.filter((b) => b.getAttribute('B') === id || b.getAttribute('E') === id), side = mine[0]?.getAttribute('B') === id ? 'E' as const : 'B' as const;
    const at = mine.length === 1 ? index.get(mine[0].getAttribute(side)) : undefined;
    return at === undefined ? [] : [{ point, line: mine[0], side, at }];
  });
  if (out.some((x) => !x.length)) return null;
  const points = out.flat(), gives = new Set(points.flatMap(({ at }, k) => (given[k] ? [at] : [])));
  return points.map(({ at, ...x }) => ({ ...x, meets: readFrom(parts, bonds, at, gives) }));
}

/**
 * What each of a label's bonds meets of the atoms inside it in a file (pointsOf). `order`: its bonds in the order of the connection points. An earlier version
 * left out the point of a dative bond drawn to a label it had opened: the others are matched without it.
 */
function pointsFor(doc: Doc, a: Atom, inner: Element, order: readonly number[]): Map<number, string> | null {
  const given = new Set(givenOf(doc, a).map((b) => b.id)), n = pointNodes(inner).length, own = n === order.length ? order : order.filter((bid) => doc.bonds.get(bid)!.display !== 'dative');
  const points = n === own.length ? pointsOf(inner, own.map((bid) => given.has(bid))) : null;
  return points && new Map(own.map((bid, k) => [bid, points[k].meets]));
}

/**
 * Join the atoms a file has inside a label (`inner`) to the label's two bonds as the label is read, where they are the other way round: the label was turned
 * round by Label Alignment, or its bonds were moved, since they were written. `bonds`: the label's bonds in the order of the connection points.
 */
export function joinInner(doc: Doc, a: Atom, inner: Element, bonds: readonly number[]): boolean {
  const ends = endsRead(doc, a), given = new Set(givenOf(doc, a).map((b) => b.id)), points = ends && pointsOf(inner, bonds.map((bid) => given.has(bid)));
  if (!ends || points?.length !== bonds.length) return false;
  const [[first, atFirst], [later, atLater]] = [...ends], p = points[bonds.indexOf(first)], q = points[bonds.indexOf(later)];
  if (!p || !q || (isSaid(p.meets, atFirst) && isSaid(q.meets, atLater)) || !isSaid(p.meets, atLater) || !isSaid(q.meets, atFirst)) return false;
  const to = p.line.getAttribute(p.side)!;
  p.line.setAttribute(p.side, q.line.getAttribute(q.side)!);
  q.line.setAttribute(q.side, to);
  return true;
}

/** What a file has inside a label against what it is read as: `way` the text the atoms inside say, as it is in the file or turned round; none where they don't tell. */
export interface Inside { way?: 'written' | 'turned'; /** The two readings are other molecules. */ differ: boolean; /** The atoms inside are neither's. */ neither: boolean }

/**
 * Which way round the text of a label told to run left is meant, by the atoms the file has inside the label (`inner`): an earlier version wrote one with
 * brackets or styled characters as typed, and not as drawn (turnedLate), which turned round is its reverse, another molecule. `order`: the label's bonds
 * in the order of the connection points. Where its neighbors are on the page is no matter: they may have been moved since the atoms inside were written.
 */
export function insideSays(doc: Doc, a: Atom, inner: Element, turned: MarkedLabel, order: readonly number[]): Inside {
  const points = pointsFor(doc, a, inner, order);
  const read = (label: string) => { const x = { ...a, label }; return endsRead(doc, x) ?? endRead(doc, x); }, written = read(a.label!), other = read(turned.text);
  if (!written && !other) return { differ: false, neither: false };
  // (a text that is no group, HN(O)C, fits nothing)
  // (nor does any where a point is missing for a metal, whose mark the other atoms are then without)
  const plain = (x?: string) => (points && points.size < order.length ? x?.replaceAll('>', '') : x);
  const fits = (ends: Map<number, string> | null) => !!ends && !!points && [...ends].every(([bid, meets]) => isSaid(points.get(bid), plain(meets)!));
  const differ = !written || !other || [...written].some(([bid, meets]) => other.get(bid) !== meets), [p, q] = [fits(written), fits(other)];
  return { differ, neither: !p && !q, ...(p !== q ? { way: p ? 'written' as const : 'turned' as const } : {}) };
}

/** A label's two bonds with an atom at each other end, where its neighbors are so nearly one above the other that the page tells its ends only by the last figure of their places, which a file rounds off. */
function upright(doc: Doc, a: Atom): boolean {
  const own = (doc.adj.get(a.id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !['hydrogen', 'ionic', 'dative'].includes(b.display));
  if (own.length !== 2 || own.some((b) => (b.a1 === a.id ? b.beginAttach : b.endAttach))) return false;
  const [p, q] = own.map((b) => doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!);
  return Math.abs(p.x - q.x) < 0.05 + 1e-3 * Math.hypot(p.x - q.x, p.y - q.y);
}

/**
 * Whether a file is to say which end of a label each of its bonds is at (ENDS_TAG), as the page doesn't for sure: its neighbors are one above the other, or a
 * charge, a radical, a third bond or having one only keeps it from being read by its ends for now.
 */
const pageUnsure = (doc: Doc, a: Atom): boolean => !!a.label && (upright(doc, a) || !labelBridge(doc, a));

/** Which way a bond goes from a label, in whole degrees: an earlier version keeps what a file says of its ends, also as it turns the drawing round. */
function wayOf(doc: Doc, id: number, bid: number): number {
  const b = doc.bonds.get(bid)!, p = doc.atoms.get(id)!, q = doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!;
  return Math.round(Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI);
}

/** Which end of a label a bond is at, for a file to say: the way the bond goes and its end as Bond.beginEnd has it. Undefined where the page tells. */
export function endForFile(doc: Doc, id: number, bid: number): string | undefined {
  const a = doc.atoms.get(id);
  const end = a && pageUnsure(doc, a) ? endOfBond(doc, a, bid) : undefined;
  return end && `${wayOf(doc, id, bid)} ${end}`;
}

/** Say on its bonds the ends a file gives for a label's (`ends`, by the bond), where the page doesn't tell them, and they are of the label as it is and its bonds go as they did. */
export function sayFileEnds(doc: Doc, id: number, said: readonly (readonly [bid: number, way: number, end: string])[]): void {
  const ends = said.map(([bid, , end]) => [bid, end] as const);
  const a = doc.atoms.get(id);
  if (!a || ends.length > 2 || ends[0][1][0] === ends[1]?.[1][0] || ends.some(([, end]) => end.slice(2) !== a.label) || !pageUnsure(doc, a)) return;
  // (moved otherwise since in an earlier version, which reads the page and not this)
  if (said.some(([bid, way]) => Math.abs(((wayOf(doc, id, bid) - way + 540) % 360) - 180) > 3)) return;
  for (const [bid, end] of ends) doc.updateBond(bid, doc.bonds.get(bid)!.a1 === id ? { beginEnd: end } : { endEnd: end });
}

/** Whether the atoms a file has inside a label are joined to its two bonds the other way round from how it is read. */
export function insideOther(doc: Doc, a: Atom, inner: Element, order: readonly number[]): boolean {
  const ends = endsRead(doc, a), points = ends && pointsFor(doc, a, inner, order);
  if (!ends || !points) return false;
  const [[first, u], [later, v]] = [...ends];
  // (one that reads the same both ways but for a metal on it, NHNH, is the same label either way)
  const plain = (x: string) => x.replaceAll('>', '');
  return plain(u) !== plain(v) && !(isSaid(points.get(first), u) && isSaid(points.get(later), v)) && isSaid(points.get(first), v) && isSaid(points.get(later), u);
}

/** Whether the atoms a file has inside a label between two bonds are joined to its bonds, a metal's too, as the label is read now. */
export function insideFits(doc: Doc, a: Atom, inner: Element, order: readonly number[]): boolean {
  const ends = endsRead(doc, a);
  if (!ends) return true;
  const points = pointNodes(inner).length === order.length ? pointsFor(doc, a, inner, order) : null;
  return !!points && [...ends].every(([bid, meets]) => isSaid(points.get(bid), meets));
}

/**
 * A drawing for a format that keeps a label's text, but not which way it runs nor which end of it each bond is at (Chem4Word's CML): a label between two bonds
 * that would be read there the other way round has its text as shown, O2C for a CO2 turned round, or the character its bond at the right end goes to.
 */
export function endsInText(c: Contents): Contents {
  const own = new Set(c.bonds.flatMap((b) => [...(b.beginEnd ? [b.a1] : []), ...(b.endEnd ? [b.a2] : [])])), atoms = new Map<number, Partial<Atom>>(), bonds = new Map<number, Partial<Bond>>();
  if (!own.size) return c;
  const doc = new Doc();
  doc.restoreContents(c);
  doc.bulk(() => {
    for (const id of own) {
      const a = doc.atoms.get(id), ends = a?.label ? endsRead(doc, a) : null;
      if (!a || !ends) continue;
      const fits = () => { const now = endsRead(doc, doc.atoms.get(id)!); return !!now && [...ends].every(([bid, meets]) => now.get(bid) === meets); };
      const right = [...ends.keys()].find((bid) => endOfBond(doc, a, bid)?.startsWith('R')), turned = drawnLeft(a.z, { text: a.label!, ...(a.labelMarks ? { marks: a.labelMarks } : {}) }, labelBonds(doc, a));
      for (const bid of ends.keys()) doc.updateBond(bid, doc.bonds.get(bid)!.a1 === id ? { beginEnd: undefined } : { endEnd: undefined });
      doc.updateAtom(id, { just: 'auto', centred: undefined, stacked: undefined });
      if (fits()) continue;
      if (turned) {
        const text = { label: turned.text, labelMarks: turned.marks };
        doc.updateAtom(id, text);
        if (fits()) { atoms.set(id, text); continue; }
        doc.updateAtom(id, { label: a.label, labelMarks: a.labelMarks });
      }
      if (right !== undefined) bonds.set(right, { ...bonds.get(right), ...(doc.bonds.get(right)!.a1 === id ? { beginAttach: a.label!.length - 1 } : { endAttach: a.label!.length - 1 }) });
    }
  });
  return atoms.size || bonds.size ? { ...c, atoms: c.atoms.map((a) => ({ ...a, ...atoms.get(a.id) })), bonds: c.bonds.map((b) => ({ ...b, ...bonds.get(b.id) })) } : c;
}
