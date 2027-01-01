// A label's text as ChemDraw has it where it is told to run left: written as drawn, MeO for OMe. The writer turns it so and the reader turns it back,
// both by the one rule here, so that a label neither is sure of is left as typed by both.

import type { Atom, Bond, Doc } from '../model';
import { labelBridge, leftOnPage, shownTurned } from '../chem/diatomic-bridge';
import { sayOtherEnds } from '../chem/label-ends';
import { arrowStart } from '../chem/label-sides';
import { labelIsotopeAtom } from '../chem/label-own-marks';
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

/** A label's atoms as read from one end of it, as text: each with its mass number, by how far along it is, and the orders of the bonds to it. `gives`: those a dative bond starts from. */
function readFrom(atoms: readonly { z: number; iso?: number }[], bonds: readonly { a: number; b: number; order: number }[], from: number, gives: ReadonlySet<number | undefined>): string {
  const seen = new Set([from]), out: string[] = [];
  // bounded: each turn sees an atom for the first time
  for (let layer: { k: number; order: number }[] = [{ k: from, order: 0 }]; layer.length;) {
    out.push(layer.map(({ k, order }) => `${order}:${atoms[k].z}:${atoms[k].iso ?? 0}${gives.has(k) ? '>' : ''}`).sort().join());
    layer = layer.flatMap(({ k }) => bonds.flatMap((b) => {
      const to = b.a === k ? b.b : b.b === k ? b.a : -1;
      if (to < 0 || seen.has(to)) return [];
      seen.add(to);
      return [{ k: to, order: b.order }];
    }));
  }
  return out.join('|');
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
 * Join the atoms a file has inside a label (`inner`) to the label's two bonds as the label is read, where they are the other way round: the label was turned
 * round by Label Alignment, or its bonds were moved, since they were written. `bonds`: the label's bonds in the order of the connection points.
 */
export function joinInner(doc: Doc, a: Atom, inner: Element, bonds: readonly number[]): boolean {
  const ends = endsRead(doc, a), given = new Set(givenOf(doc, a).map((b) => b.id)), points = ends && pointsOf(inner, bonds.map((bid) => given.has(bid)));
  if (!ends || points?.length !== bonds.length) return false;
  const [[first, atFirst], [later, atLater]] = [...ends], p = points[bonds.indexOf(first)], q = points[bonds.indexOf(later)];
  if (!p || !q || atFirst === atLater || p.meets !== atLater || q.meets !== atFirst) return false;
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
  const given = new Set(givenOf(doc, a).map((b) => b.id)), points = pointsOf(inner, order.map((bid) => given.has(bid)));
  const read = (label: string) => { const x = { ...a, label }; return endsRead(doc, x) ?? endRead(doc, x); }, written = read(a.label!), other = read(turned.text);
  if ((!written && !other) || points?.length !== order.length) return { differ: false, neither: false };
  // (a text that is no group, HN(O)C, fits nothing)
  const fits = (ends: Map<number, string> | null) => !!ends && order.every((bid, k) => !ends.has(bid) || ends.get(bid) === points[k].meets);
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

/** Whether a file is to say that a label's ends are told by the atoms inside it (TURNED_TAG), which older files, whose atoms inside may be out of date, don't. */
export const endsInside = (doc: Doc, a: Atom): boolean => !!a.label && upright(doc, a) && !!endsRead(doc, a);

/**
 * Whether the atoms a file has inside a label are joined to its two bonds the other way round from how it is read. `tagged`: the file says that they tell which
 * ends its bonds are at (endsInside): then the bonds say so (Bond.beginEnd), and the two agree.
 */
export function insideOther(doc: Doc, a: Atom, inner: Element, order: readonly number[], tagged: boolean): boolean {
  const ends = endsRead(doc, a), given = new Set(givenOf(doc, a).map((b) => b.id)), points = ends && pointsOf(inner, order.map((bid) => given.has(bid)));
  if (!ends || points?.length !== order.length) return false;
  const [[first, u], [later, v]] = [...ends], at = (bid: number) => points[order.indexOf(bid)]?.meets;
  // (one that reads the same both ways but for a metal on it, NHNH, is the same label either way)
  const plain = (x: string) => x.replaceAll('>', '');
  if (plain(u) === plain(v) || at(first) !== v || at(later) !== u) return false;
  if (!tagged || !upright(doc, a)) return true;
  sayOtherEnds(doc, a.id);
  return false;
}
