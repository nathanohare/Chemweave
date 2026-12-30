// A step across an equivalency sign (a '(turn)' step in Animate Reaction) has no arrow to keep a
// pairing chosen by hand: the sign is only lines. The pairing is kept on one atom of the
// structure after the sign (Atom.turnMorph), and moved to another atom of that structure when an
// edit takes its atom away or splits it off.

import type { Doc, MorphStep } from '../model';

/**
 * The atom of a structure that keeps a turn step's pairing: its first atom that is drawn as an
 * atom of its own (not a multicentre point or a point of attachment, which files keep no tag on).
 */
export function turnHolder(doc: Doc, atoms: Iterable<number>): number | undefined {
  let best: number | undefined;
  for (const id of atoms) {
    const a = doc.atoms.get(id);
    if (a && !a.multi && !a.attach && (best === undefined || id < best)) best = id;
  }
  return best;
}

/**
 * A turn step's pairing naming other atoms (`idOf`, as when its structures are copied), without
 * the pairs, shifts and slides that lose an atom; undefined when none is left.
 */
export function turnMorphFor(m: MorphStep, idOf: (id: number) => number | undefined): MorphStep | undefined {
  const map = <T extends number[]>(ids: T): T | null => { const o = ids.map(idOf); return o.every((x) => x !== undefined) ? o as T : null; };
  const out: MorphStep = {};
  const pairs = (m.pairs ?? []).map(map).filter((x): x is [number, number] => !!x);
  const shifts = (m.shifts ?? []).map(map).filter((x): x is [number, number, number] => !!x);
  const slides = (m.slides ?? []).map(([p, q]) => { const a = map(p), b = map(q); return a && b ? [a, b] as [[number, number], [number, number]] : null; }).filter((x): x is [[number, number], [number, number]] => !!x);
  if (pairs.length) out.pairs = pairs;
  if (m.exact) out.exact = true;
  if (shifts.length) out.shifts = shifts;
  if (slides.length) out.slides = slides;
  return out.pairs || out.shifts || out.slides ? out : undefined;
}

/** The atoms a turn step's pairing names. */
function namedBy(m: MorphStep): number[] {
  return [...(m.pairs ?? []).flat(), ...(m.shifts ?? []).flat(), ...(m.slides ?? []).flat(2)];
}

/** Whether a turn step's pairing starts from a structure with these atoms: one of its starting atoms is among them (or it names none). */
export function startsIn(m: MorphStep, from: ReadonlySet<number>): boolean {
  const starts = [...(m.pairs ?? []).map((p) => p[0]), ...(m.shifts ?? []).flat(), ...(m.slides ?? []).flatMap((s) => s[0])];
  return !starts.length || starts.some((id) => from.has(id));
}

/**
 * Keep a turn step's pairing on its second structure (`atoms`), in place of one kept there before for the
 * same step (`from`: the atoms it starts from; another step's, from another drawing of it, stays on an atom of its own);
 * one left on the step's other structures (`others`: the first structure, once the two swapped
 * sides) for this same step is taken off. A pairing there that names none of `atoms` is the step
 * before's (that structure is the second of an earlier turn step), and stays, whichever steps
 * the animation shows now. Call inside an edit.
 */
export function setTurnMorph(doc: Doc, atoms: number[], m: MorphStep | undefined, others: number[] = [], from?: number[]): void {
  const first = from && new Set(from);
  // (a pairing whose starting atoms are all gone is no step's)
  const elses = new Set(first ? atoms.filter((id) => { const t = doc.atoms.get(id)?.turnMorph; return !!t && !startsIn(t, first) && startsIn(t, new Set(doc.atoms.keys())); }) : []);
  const free = atoms.filter((id) => !elses.has(id));
  const holder = m ? turnHolder(doc, free) : undefined;
  const mine = new Set(atoms);
  for (const id of free) if (id !== holder && doc.atoms.get(id)?.turnMorph) doc.updateAtom(id, { turnMorph: undefined });
  for (const id of others) {
    const t = doc.atoms.get(id)?.turnMorph;
    if (t && namedBy(t).some((x) => mine.has(x))) doc.updateAtom(id, { turnMorph: undefined });
  }
  if (holder !== undefined) doc.updateAtom(holder, { turnMorph: m });
}

/**
 * After an edit that took atoms or bonds away: each turn step's pairing whose atom is gone, or no
 * longer in the structure its pairs land on (the structure was split), moved to an atom of that
 * structure. Runs inside the edit, so one Undo takes back both. Returns how many moved.
 */
export function tidyTurnMorph(doc: Doc, before: ReadonlyMap<string, unknown>): number {
  let removed = false;
  for (const [key, was] of before) {
    if (!was) continue;
    const id = Number(key.slice(1));
    if ((key[0] === 'a' && !doc.atoms.has(id)) || (key[0] === 'b' && !doc.bonds.has(id))) { removed = true; break; }
  }
  if (!removed) return 0;
  const jobs: { from?: number; m: MorphStep; near: number[] }[] = [];
  for (const a of doc.atoms.values()) if (a.turnMorph) jobs.push({ from: a.id, m: a.turnMorph, near: [a.id] });
  for (const [key, was] of before) {
    const id = Number(key.slice(1));
    const m = (was as { turnMorph?: MorphStep } | null)?.turnMorph;
    if (key[0] !== 'a' || doc.atoms.has(id) || !m) continue;
    // the atoms it was bonded to, to find its structure by when no pair names one that is left
    const near: number[] = [];
    for (const [k, b] of before) {
      const o = b as { a1?: number; a2?: number } | null;
      if (k[0] === 'b' && o && (o.a1 === id || o.a2 === id)) near.push(o.a1 === id ? o.a2! : o.a1!);
    }
    jobs.push({ m, near });
  }
  let moved = 0;
  const size = (m: MorphStep | undefined) => (m?.pairs?.length ?? 0) + (m?.shifts?.length ?? 0) + (m?.slides?.length ?? 0);
  for (const j of jobs) {
    // (the pairs, shifts and slides naming an atom that is gone go: they could not be resolved, and an animation would only say so)
    const live = turnMorphFor(j.m, (id) => (doc.atoms.has(id) ? id : undefined));
    const pruned = size(live) !== size(j.m);
    const tidy = () => { if (pruned && j.from !== undefined) doc.updateAtom(j.from, { turnMorph: live }); };
    const lands = (j.m.pairs ?? []).map((p) => p[1]).filter((id) => doc.atoms.has(id));
    const start = lands[0] ?? j.near.find((id) => doc.atoms.has(id));
    if (start === undefined) { tidy(); continue; }
    const frag = doc.fragmentOf(start);
    if (j.from !== undefined && frag.has(j.from)) { tidy(); continue; }
    // (an atom with no pairing of its own, where there is one: a structure can keep those of two steps)
    const holder = turnHolder(doc, [...frag].filter((id) => !doc.atoms.get(id)?.turnMorph)) ?? turnHolder(doc, frag);
    if (holder === undefined || holder === j.from) { tidy(); continue; }
    if (j.from !== undefined) doc.updateAtom(j.from, { turnMorph: undefined });
    // (nothing left to keep: the holder, which may have a pairing of its own, is not written to)
    const keep = pruned ? live : j.m;
    if (!keep) continue;
    doc.updateAtom(holder, { turnMorph: keep });
    moved++;
  }
  return moved;
}
