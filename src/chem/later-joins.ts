// The bonds a label's atom makes at a later atom of its label, as the molfile writer joins them.
import { joinValence, otherIsMetal, outsideValence, type Atom, type Bond, type Doc } from '../model';
import { atomLabelGraph, labelGraph, labelJoinAt, readAsWritten } from './labels';
import { lowestValence, maxValence } from './elements';

/** Bonds that meet the first atom, including ambiguous attachment characters. */
export function headBonds(doc: Doc, a: Atom, bonds: Bond[]): Bond[] {
  const label = a.label;
  if (!label) return bonds;
  const ext = bonds.reduce((n, b) => n + joinValence(b), 0);
  const kept = a.group && atomLabelGraph(a, ext);
  if (a.group && (!kept || !readAsWritten(labelGraph(label, ext), kept))) return bonds;
  return bonds.filter((b) => {
    const at = b.a1 === a.id ? b.beginAttach : b.endAttach;
    return !at || !labelJoinAt(label, ext, at, joinValence(b), otherIsMetal(doc, b, a.id)).k;
  });
}

/** Assign all lines before checking room. Two lines can each fit the same last place. */
export function labelLoads(doc: Doc, a: Atom, includeMetals = true) {
  const label = a.label!;
  const bonds = (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!).filter((b) => !outsideValence(b));
  const ext = bonds.reduce((s, b) => s + joinValence(b), 0);
  const loads = new Map<number, { own: number; pairs: number; lines: number }>();
  let taken = 0, metals = 0;
  for (const b of bonds) {
    const metal = otherIsMetal(doc, b, a.id);
    const at = b.a1 === a.id ? b.beginAttach : b.endAttach;
    const j = at && !a.group ? labelJoinAt(label, ext, at, joinValence(b), metal) : null;
    if (!j?.k) { if (metal) metals++; continue; }
    if (!metal || includeMetals) taken += joinValence(b);
    const load = loads.get(j.k) ?? { own: 0, pairs: 0, lines: 0 };
    if (j.gives) load.pairs++;
    else load.own += joinValence(b);
    if (metal && b.order === 1) load.lines++;
    loads.set(j.k, load);
  }
  const over: { atom: number; z: number; used: number; max: number }[] = [];
  for (const [k, load] of loads) {
    // Use the graph that admitted the line. Removing every line first turns CH2S into C=S.
    const g = labelGraph(label, ext - (load.pairs ? 1 : 0));
    const x = g?.atoms[k];
    if (!g || !x) continue;
    const inner = g.bonds.reduce((s, b) => s + (b.a === k || b.b === k ? b.order : 0), x.hCount ?? 0);
    const used = inner + load.own + (x.z === 7 ? Math.max(0, load.pairs - 1) : 0);
    const low = lowestValence(x.z);
    const soft = !x.charge && (x.z === 15 || x.z === 16) && low !== undefined
      && load.lines > 1 && inner < low && used > low && (used - low) % 2 !== 0;
    const max = soft ? low : maxValence(x.z, x.charge);
    if (max !== undefined && used > max) over.push({ atom: k, z: x.z, used, max });
  }
  return { taken, metals, over };
}

/**
 * The valence that bonds drawn to a later atom of a label take (the =O at the P of C(O)P(CH3)2,
 * labelAtomAt): it is that atom's, so the label is read with only the rest on its first atom, or the
 * first atom has no room left for its own groups. `own`: the label's valence from its bonds; `keep`:
 * which bonds count. A metal's line is left as it was (one to a later N or O is a lone pair given,
 * labelJoinAt).
 */
export function laterJoinValence(doc: Doc, id: number, label: string, own: number, keep: (b: Bond) => boolean = () => true): number {
  let later = 0;
  for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid);
    if (!b || !keep(b) || outsideValence(b) || otherIsMetal(doc, b, id)) continue;
    const at = b.a1 === id ? b.beginAttach : b.a2 === id ? b.endAttach : undefined;
    if (!at) continue;
    if (labelJoinAt(label, own, at, joinValence(b), false).k) later += joinValence(b);
  }
  return Math.min(later, own);
}
