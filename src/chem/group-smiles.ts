// A drawn group written as SMILES, starting at the atom where it joins the rest of the
// structure, for nicknames of the person's own and contracted labels.

import { outsideValence, type Atom, type Bond, type Doc } from '../model';
import { SYMBOLS, implicitHydrogens } from './elements';
import { atomLabelGraph, kekulize, type MiniGraph } from './labels';
import { ringBondIds, stereoAnchor, stereoSense } from './stereo';

/** Atoms written without brackets when they have no charge, isotope or fixed hydrogens. */
const PLAIN = new Set(['B', 'C', 'N', 'O', 'P', 'S', 'F', 'Cl', 'Br', 'I']);

/** The group as a small graph, first atom `start`; labels on its end atoms (OMe, Ph) are opened up. */
export function groupGraph(doc: Doc, ids: Set<number>, start: number): MiniGraph | null {
  const g: MiniGraph = { atoms: [], bonds: [] };
  const index = new Map<number, number>();
  const order = [start, ...[...ids].filter((id) => id !== start)];
  for (const id of order) {
    const a = doc.atoms.get(id);
    if (!a || a.attach) return null;
    index.set(id, g.atoms.length);
    if (a.label) {
      // a label inside the group: its own atoms, joined where the label's first atom is
      const inner = doc.neighbors(id).filter((n) => ids.has(n.id)).length + (id === start ? 1 : 0);
      // (a contracted label by its own group, whatever nicknames this session has)
      const lg = atomLabelGraph(a, inner);
      if (!lg) return null;
      const base = g.atoms.length;
      g.atoms.push(...lg.atoms.map((m) => ({ ...m })));
      g.bonds.push(...lg.bonds.map((b) => ({ a: b.a + base, b: b.b + base, order: b.order })));
    } else {
      g.atoms.push({ z: a.z, charge: a.charge, aromatic: false, dummy: a.z === 0, iso: a.isotope || undefined });
    }
  }
  for (const b of doc.bonds.values()) {
    if (!ids.has(b.a1) || !ids.has(b.a2) || outsideValence(b)) continue;
    g.bonds.push({ a: index.get(b.a1)!, b: index.get(b.a2)!, order: b.order === 4 ? 1 : b.order });
  }
  return g;
}

/**
 * The graph with its aromatic (1.5) bonds as alternating single and double bonds, or null when no
 * such pattern fits. A nitrogen with two bonds and no hydrogens written (pyridine's N, or pyrrole's
 * NH drawn without its H) is first taken as pyridine-type; where that leaves no Kekulé structure
 * (pyrrole, indole, imidazole), one or two of them are given their H, as a five-membered ring's
 * N gives its lone pair to the ring (Clayden, Organic Chemistry, 2nd ed., ch. 29).
 */
export function kekuleGraph(g: MiniGraph): MiniGraph | null {
  const fits = (bonds: { order: number }[]) => !bonds.some((b) => b.order === 1.5);
  const bonds = kekulize(g);
  if (fits(bonds)) return { atoms: g.atoms, bonds };
  const degree = g.atoms.map(() => 0);
  const aromatic = new Set<number>();
  for (const b of g.bonds) {
    degree[b.a]++; degree[b.b]++;
    if (b.order === 1.5) { aromatic.add(b.a); aromatic.add(b.b); }
  }
  const nh = [...aromatic].filter((i) => g.atoms[i].z === 7 && !g.atoms[i].charge && g.atoms[i].hCount === undefined && degree[i] === 2);
  const withH = (hs: number[]): MiniGraph | null => {
    const atoms = g.atoms.map((a, i) => (hs.includes(i) ? { ...a, hCount: 1 } : a));
    const k = kekulize({ atoms, bonds: g.bonds });
    return fits(k) ? { atoms, bonds: k } : null;
  };
  for (let i = 0; i < nh.length; i++) {
    const one = withH([nh[i]]);
    if (one) return one;
  }
  for (let i = 0; i < nh.length; i++) for (let j = i + 1; j < nh.length; j++) {
    const two = withH([nh[i], nh[j]]);
    if (two) return two;
  }
  return null;
}

/** SMILES for a small graph, starting at its first atom (aromatic bonds written as double and single). */
export function graphSmiles(graph: MiniGraph, ext0 = 0): string {
  // (rings with no Kekulé structure keep their 1.5 bonds, written as single: selectedGroup refuses those)
  const g = kekuleGraph(graph) ?? graph;
  const bonds = g === graph ? kekulize(graph) : g.bonds;
  // bonds each atom makes (the first also makes `ext0` to the rest of the drawing), for the
  // hydrogens an atom written in brackets must show: [13CH3], [NH3+], [SiH3]
  const valence = g.atoms.map((_, i) => (i === 0 ? ext0 : 0));
  for (const b of bonds) { valence[b.a] += b.order; valence[b.b] += b.order; }
  const nbrs = g.atoms.map(() => [] as { to: number; order: number; bond: number }[]);
  bonds.forEach((b, i) => { nbrs[b.a].push({ to: b.b, order: b.order, bond: i }); nbrs[b.b].push({ to: b.a, order: b.order, bond: i }); });
  const seen = new Set<number>();
  const treeBonds = new Set<number>();
  // first pass: which bonds close rings
  const visit = (i: number) => {
    seen.add(i);
    for (const n of nbrs[i]) if (!seen.has(n.to)) { treeBonds.add(n.bond); visit(n.to); }
  };
  visit(0);
  const ringNum = new Map<number, number>();
  let nextRing = 1;
  const sym = (i: number): string => {
    const m = g.atoms[i];
    if (m.dummy) return '*';
    const s = SYMBOLS[m.z] ?? '*';
    if (PLAIN.has(s) && !m.charge && !m.iso && m.hCount === undefined) return s;
    const hs = m.hCount ?? implicitHydrogens(m.z, valence[i], m.charge);
    const h = hs ? (hs > 1 ? `H${hs}` : 'H') : '';
    const c = m.charge ? (m.charge > 0 ? '+' : '-') + (Math.abs(m.charge) > 1 ? Math.abs(m.charge) : '') : '';
    return `[${m.iso || ''}${s}${h}${c}]`;
  };
  const bondSym = (o: number) => (o === 2 ? '=' : o === 3 ? '#' : '');
  const done = new Set<number>();
  const write = (i: number, from: number): string => {
    done.add(i);
    let out = sym(i);
    // ring closures at this atom
    for (const n of nbrs[i]) {
      if (treeBonds.has(n.bond) || n.bond === from) continue;
      let k = ringNum.get(n.bond);
      if (k === undefined) { k = nextRing++; ringNum.set(n.bond, k); out += bondSym(n.order); }
      out += k > 9 ? `%${k}` : String(k);
    }
    const kids = nbrs[i].filter((n) => treeBonds.has(n.bond) && n.bond !== from && !done.has(n.to));
    kids.forEach((n, j) => {
      const part = bondSym(n.order) + write(n.to, n.bond);
      out += j < kids.length - 1 ? `(${part})` : part;
    });
    return out;
  };
  return g.atoms.length ? write(0, -1) : '';
}

/**
 * The selected atoms as a group: the atom joined to the rest of the drawing (by exactly one bond)
 * and the group's SMILES from there; null with the reason when the selection isn't one group.
 */
export function selectedGroup(doc: Doc, ids: Iterable<number>): { start: number; smiles: string; outside: number | null } | { error: string } {
  const set = new Set([...ids].filter((id) => doc.atoms.has(id) && !doc.atoms.get(id)!.attach));
  if (!set.size) return { error: 'Select the atoms of the group first.' };
  // a dative, hydrogen or ionic bond inside the group isn't in its SMILES (no valence of its own),
  // so the label would lose it, and an atom joined only by one would be left out and then deleted
  for (const b of doc.bonds.values()) if (set.has(b.a1) && set.has(b.a2) && outsideValence(b)) return { error: 'The group has a dative, hydrogen, ionic or partial bond inside it, which a label can\'t keep. Select a group joined by ordinary bonds.' };
  // where it joins: one bond out of the selection, or a wavy attachment point
  const out: { inside: number; outside: number }[] = [];
  for (const id of set) for (const n of doc.neighbors(id)) if (!set.has(n.id)) out.push({ inside: id, outside: n.id });
  if (out.length > 1) return { error: 'The group joins the rest of the structure by more than one bond. Select a group that hangs off by a single bond.' };
  const start = out[0]?.inside ?? [...set][0];
  // one piece: every selected atom is reached from the join through bonds inside the selection
  // (the SMILES is written from the join, so a separate piece would be left out and then deleted)
  const reached = new Set([start]);
  // (by the bonds groupGraph writes: not dative, hydrogen, ionic or partial ones)
  for (const todo = [start]; todo.length;) {
    const at = todo.pop()!;
    for (const bid of doc.adj.get(at) ?? []) {
      const b = doc.bonds.get(bid);
      const n = b && (b.a1 === at ? b.a2 : b.a1);
      if (b && n !== undefined && !outsideValence(b) && set.has(n) && !reached.has(n)) { reached.add(n); todo.push(n); }
    }
  }
  if (reached.size < set.size) return { error: 'Select the atoms of one group: the selection is in more than one piece.' };
  const g = groupGraph(doc, set, start);
  if (!g) return { error: 'A label in the group can\'t be read as chemistry.' };
  // an aromatic ring with no single-and-double pattern would be written saturated (review #491)
  if (!kekuleGraph(g)) return { error: 'An aromatic ring in the group can\'t be written with alternating single and double bonds. Draw its double bonds (or label its NH) first.' };
  const join = out[0] ? doc.bondBetween(out[0].inside, out[0].outside) : undefined;
  // an aromatic join (order 1.5) is one bond to the group's first atom, as labelTip counts it
  return { start, smiles: graphSmiles(g, join ? (join.order === 1.5 ? 1 : Math.round(join.order)) : 0), outside: out[0]?.outside ?? null };
}

/** A bond's stereo sense, an aromatic (1.5) bond with a wedge read as a single one, as the molfile writer reads it. */
const senseOf = (b: Bond) => stereoSense(b.order === 1.5 ? { ...b, order: 1 } : b);

/**
 * Why Contract Label can't fold these atoms into a label without losing their stereochemistry, or
 * null: a wedged or hashed bond at a stereocentre in the group (the label's atom included, as a
 * labelled atom is never a stereocentre), or a double bond with E/Z geometry that has an end in the
 * group. The group's SMILES has no stereo marks and the drawn atoms are removed, so either would be
 * lost. A double bond in a ring, one drawn crossed (E or Z not known) and one with two alike
 * plain end atoms on an end (=CH2, =C(CH3)2, =CF2) have none to lose.
 */
export function groupStereoLoss(doc: Doc, ids: Iterable<number>): string | null {
  const set = new Set([...ids].filter((id) => doc.atoms.has(id)));
  let rings: Set<number> | null = null;
  const others = (at: number, not: number) => (doc.adj.get(at) ?? []).flatMap((bid) => {
    const b = doc.bonds.get(bid);
    if (!b || outsideValence(b)) return [];
    const n = b.a1 === at ? b.a2 : b.a1;
    return n === not ? [] : [{ b, a: doc.atoms.get(n)! }];
  });
  // an end whose other groups can't tell E from Z: none (=CH2 drawn bare has no others), or two alike end atoms
  const noEZ = (at: number, not: number) => {
    const o = others(at, not);
    if (!o.length) return true;
    if (o.length !== 2) return false;
    const [p, q] = o;
    const key = (x: { b: Bond; a: Atom }) => `${x.a.z}|${x.a.label ?? ''}|${x.a.group ?? ''}|${x.a.charge}|${x.a.isotope}|${x.b.order}`;
    return doc.degree(p.a.id) === 1 && doc.degree(q.a.id) === 1 && key(p) === key(q);
  };
  for (const id of set) {
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!;
      const sense = senseOf(b);
      if (sense === 'up' || sense === 'down') {
        const at = stereoAnchor(doc, b.order === 1.5 ? { ...b, order: 1 } : b);
        if (at !== null && set.has(at)) return 'The group has wedged or hashed bonds, and a label can\'t keep its stereochemistry. Contracting it would lose them: keep the group drawn out.';
      }
      if (b.order === 2 && b.display !== 'wavy') {
        rings ??= ringBondIds(doc);
        if (rings.has(b.id) || noEZ(b.a1, b.a2) || noEZ(b.a2, b.a1)) continue;
        return 'The group has a double bond with E/Z geometry, which a label can\'t keep. Contracting it would lose it: keep the group drawn out.';
      }
    }
  }
  return null;
}
