// A label with two different groups on its atom, CMe(OH) or P(O)Ph, drawn between two bonds: its text doesn't say which group is on
// which side, so a wedge from it shows no R or S. Files, the engine, Check Structure and Expand Label all ask here.

import { outsideValence, type Atom, type Doc } from '../model';
import { labelBridge } from './diatomic-bridge';
import { isMetal, valenceOfBonds } from './elements';
import { hasStereoMarks } from './label-stereo';
import { atomLabelGraph, type MiniGraph } from './labels';
import { wedgeEnd } from './stereo';

/** Has a group's first atom two or more different groups on it, with no stereo of its own given for them? Two alike, CMe2 or SO2, make no stereocenter. */
export function hasTwoSides(g: MiniGraph): boolean {
  if (g.atoms.length < 3 || g.atoms[0].dummy || isMetal(g.atoms[0].z) || hasStereoMarks(g)) return false;
  const next = g.atoms.map(() => [] as { to: number; order: number }[]);
  for (const b of g.bonds) { next[b.a].push({ to: b.b, order: b.order }); next[b.b].push({ to: b.a, order: b.order }); }
  // (each group in words, atom by atom from the label's: alike groups are written alike)
  const seen = new Set([0]), walk = (first: number, order: number): string => {
    const out: string[] = [], stack = [{ to: first, order, depth: 0 }];
    while (stack.length) {
      const { to, order: o, depth } = stack.pop()!;
      if (seen.has(to)) { out.push(`${depth}~${o}`); continue; }
      seen.add(to);
      const a = g.atoms[to];
      out.push(`${depth}:${o}:${a.dummy ? a.generic ?? '*' : a.z}:${a.charge}:${a.iso ?? 0}:${a.hCount ?? ''}`);
      for (const n of next[to]) if (n.to !== 0) stack.push({ ...n, depth: depth + 1 });
    }
    return out.join(' ');
  };
  return new Set(next[0].filter((n) => !seen.has(n.to)).map((n) => walk(n.to, n.order))).size > 1;
}

/** The wedges and hashes from a label with two different groups on its atom, between two bonds: the ones that show no R or S. */
export function unsaidWedges(doc: Doc, a: Atom | undefined, given?: MiniGraph | null): number[] {
  const adj = a ? doc.adj.get(a.id) ?? [] : [];
  if (!a?.label || adj.length !== 2) return [];
  const out = adj.filter((bid) => wedgeEnd(doc, doc.bonds.get(bid)!)?.at === a.id);
  if (!out.length || labelBridge(doc, a)) return [];
  const g = given ?? atomLabelGraph(a, valenceOfBonds(adj.map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b)).map((b) => b.order)));
  return g && hasTwoSides(g) ? out : [];
}

/** What Check Structure says of such a wedge. */
export const UNSAID_WEDGE = 'This label has two different groups on its atom and does not say which side each is on, so its wedge shows no R or S. Draw the groups out to show one.';
