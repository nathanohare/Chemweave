// What names atoms by id (a ring fill's corners, a frame's atoms, an attached caption's structure, a
// reaction step's 'a<id>' roles, an arrow's animation pairing) after a change has taken some of those
// atoms away: Delete, the Eraser, a structure replaced by the Assistant or
// the live link, Contract Label. Run as each change finishes (Doc.commit, Doc.amend), after the
// editor's own tidying, so it only lets go of the ids nothing else has seen to (Join names the atom
// kept itself: chem/join.ts).
//
// Not run for Doc.bulk: a bulk change keeps no record of what it changed (so a big file opens fast),
// and its callers build or copy drawings (reading a file, previews, putting back a slide's contents)
// rather than take atoms out of a person's drawing; the one that does (the command line's chemistry
// file writer, cli/ops.ts) takes a figure's atoms out of a throwaway copy whose figures are not
// written. A Smart Scheme's species frames name one atom of each structure in them (chem/smart-scheme.ts),
// so a gone one is swapped for what is left of its structure, as attached labels are.

import { mapSpeciesAtoms, type Arrow, type Bond, type Doc, type Entity, type Frame, type MorphStep, type StepRoles, isDataFrame, type Shape } from '../model';
import { turnMorphFor } from '../morph/turn-pairing';
import { moCaptionRoles } from '../design/mo';
import { arrowKind } from './reaction';

/** The lists of a reaction step's roles. */
export const ROLE_LISTS = ['reactants', 'products', 'above', 'below', 'plusses', 'inside'] as const;

/** A structure left after the change: how many atoms it has and its lowest atom id. */
interface Piece { size: number; lowest: number; atoms: Set<number> }

/**
 * At the end of a change (`before` holds how the changed things were): ids of atoms the change
 * took away are let go (returns the shapes whose frame lists that changed). A reaction step's role or an attached label naming a structure by one of
 * them names it by an atom of what is left of it (the largest piece, by its lowest id, as reaction
 * steps name structures); a label whose structure is gone altogether goes with it, as it does in
 * the editor (editor/attached.ts, refitAttached). A frame only lets go of the atoms that are gone:
 * it never takes in atoms it didn't hold (a frame round part of a structure, or one drawn again
 * from its data, which deletes the atoms it holds). A ring fill that lost a corner goes, as its
 * ring is broken. Call inside the edit, so it is undone with it.
 */
export function forgetGoneAtoms(doc: Doc, before: ReadonlyMap<string, Entity | null>): Set<number> {
  const changed = new Set<number>();
  forgetAtoms(doc, before, changed);
  // then the texts, arrows and shapes the change took away, those this took away with the atoms (a
  // label whose structure is gone, a ring fill) included: `before` is the change's own record, which
  // the removals above add to (frames and reaction steps let go of them too)
  const goneOther = { c: new Set<number>(), r: new Set<number>(), s: new Set<number>() };
  // (one made and taken away in the same change too: what the change made may name it)
  for (const key of before.keys()) {
    const id = Number(key.slice(1));
    if (key[0] === 'c') { if (!doc.captions.has(id)) goneOther.c.add(id); }
    else if (key[0] === 'r') { if (!doc.arrows.has(id)) goneOther.r.add(id); }
    else if (key[0] === 's') { if (!doc.shapes.has(id)) goneOther.s.add(id); }
  }
  if (goneOther.c.size || goneOther.r.size || goneOther.s.size) forgetGoneParts(doc, goneOther, changed, before);
  return changed;
}

function forgetAtoms(doc: Doc, before: ReadonlyMap<string, Entity | null>, changed: Set<number>): void {
  /** The structures this change made, looked for once a frame needs them. */
  let newOnes: NewStructure[] | undefined;
  const gone = new Set<number>();
  // (one made and taken away in the same change too: a frame or step the change made may name it)
  for (const key of before.keys()) {
    if (key[0] !== 'a') continue;
    const id = Number(key.slice(1));
    if (!doc.atoms.has(id)) gone.add(id);
  }
  // bonds taken out between atoms that stay (Delete or the Eraser on a bond alone, or on a bond and
  // an atom nearby together): the structure may be in two pieces now, as it is when an atom goes
  const cut: Bond[] = [];
  for (const [key, e] of before) {
    if (key[0] !== 'b' || !e || doc.bonds.has(Number(key.slice(1)))) continue;
    const { a1, a2 } = e as Bond;
    if (doc.atoms.has(a1) && doc.atoms.has(a2)) cut.push(e as Bond);
  }
  if (!gone.size && !cut.length) return;
  // what joined a gone atom to the rest of its structure (taken away with it): its bonds, and a
  // multicentre point's atoms (η-bonded rings), as fragmentOf follows them. (A bond taken out between
  // atoms that stay is not one of them: a piece beyond it is found by cutLinks, which a Smart Scheme
  // frame walks only past pieces no other frame holds)
  const was = new Map<number, number[]>();
  const link = (a: number, b: number) => { const l = was.get(a); if (l) l.push(b); else was.set(a, [b]); };
  for (const [key, e] of before) {
    if (!e) continue;
    if (key[0] === 'b') {
      const { a1, a2 } = e as Bond;
      if (gone.has(a1) || gone.has(a2)) { link(a1, a2); link(a2, a1); }
    } else if (key[0] === 'a') {
      const id = Number(key.slice(1)), multi = (e as { multi?: number[] }).multi;
      if (multi) for (const m of multi) if (gone.has(id) || gone.has(m)) { link(id, m); link(m, id); }
    }
  }
  // (bonds made and taken away again in the same change were never in `before`: nothing names them)
  // bonds this change made: a structure is what was left of it, so one drawn in the same change between
  // two structures (delete two atoms and bond the pieces in one step) does not join another molecule's
  // atoms to it
  const fresh = new Set<number>();
  for (const [key, e] of before) if (key[0] === 'b' && !e) fresh.add(Number(key.slice(1)));
  /** The structure atom `a` is in, through the bonds there were before the change (fragmentOf's walk). */
  const fragmentBefore = (a: number): Set<number> => {
    if (!fresh.size) return doc.fragmentOf(a);
    const seen = new Set<number>([a]), stack = [a];
    while (stack.length) {
      const id = stack.pop()!;
      for (const bid of doc.adj.get(id) ?? []) {
        if (fresh.has(bid)) continue;
        const b = doc.bonds.get(bid);
        if (!b) continue;
        const n = b.a1 === id ? b.a2 : b.a1;
        if (!seen.has(n) && doc.atoms.has(n)) { seen.add(n); stack.push(n); }
      }
      for (const m of [...(doc.atoms.get(id)?.multi ?? []), ...(doc.centresOf.get(id) ?? [])]) {
        if (!seen.has(m) && doc.atoms.has(m)) { seen.add(m); stack.push(m); }
      }
    }
    return seen;
  };
  /** Each atom left in a structure a gone atom was in: the piece it is in (worked out once a piece). */
  const pieceOf = new Map<number, Piece>();
  const piece = (a: number): Piece => {
    const known = pieceOf.get(a);
    if (known) return known;
    const f = fragmentBefore(a);
    let lowest = Infinity;
    for (const x of f) if (x < lowest) lowest = x;
    const p: Piece = { size: f.size, lowest, atoms: f };
    for (const x of f) pieceOf.set(x, p);
    return p;
  };
  /** Which Smart Scheme frames name an atom of each piece (as the drawing is now: the pieces a frame holds). */
  let held: Map<Piece, Set<number>> | undefined;
  const heldBy = (): Map<Piece, Set<number>> => {
    if (held) return held;
    held = new Map();
    for (const sh of doc.shapes.values()) {
      if (!sh.smart || !sh.frame) continue;
      for (const id of sh.frame.atoms) {
        if (!doc.atoms.has(id)) continue;
        const p = piece(id), l = held.get(p);
        if (l) l.add(sh.id); else held.set(p, new Set([sh.id]));
      }
    }
    return held;
  };
  /** The Smart Scheme frames, each with the atoms it names (made once). */
  let smartList: { id: number; names: Set<number> }[] | undefined;
  const smarts = (): { id: number; names: Set<number> }[] => (smartList ??= [...doc.shapes.values()].filter((o) => o.smart && o.frame).map((o) => ({ id: o.id, names: new Set(o.frame!.atoms) })));
  /**
   * The frames that took in a piece no frame held, with the frames that held the piece it came from (one
   * structure held by several frames is theirs together): a later frame takes it only if it is one of them.
   * A piece between two frames that each hold a different piece goes to the first of them and no other.
   */
  const claimed = new Map<Piece, Set<number>>();
  const holdersOf = (p: Piece): Set<number> => new Set([...(heldBy().get(p) ?? []), ...(claimed.get(p) ?? [])]);
  /** For each piece, the pieces on the other side of a bond taken out between atoms that stay (made once). */
  let links: Map<Piece, Piece[]> | undefined;
  const cutLinks = (): Map<Piece, Piece[]> => {
    if (links) return links;
    links = new Map();
    // (a structure as the drawing is now, found once a structure: a bond taken out and another made, in the same change, still joins the two)
    const now = new Map<number, Set<number>>();
    const joined = (u: number, v: number): boolean => {
      let f = now.get(u);
      if (!f) { f = doc.fragmentOf(u); for (const x of f) now.set(x, f); }
      return f.has(v);
    };
    const add = (p: Piece, q: Piece) => { const l = links!.get(p); if (l) l.push(q); else links!.set(p, [q]); };
    for (const b of cut) {
      if (joined(b.a1, b.a2)) continue;
      const p = piece(b.a1), q = piece(b.a2);
      if (p === q) continue;
      add(p, q);
      add(q, p);
    }
    return links;
  };
  const memo = new Map<number, number[]>();
  /**
   * The pieces left of the structure atom `id` was in: each by its lowest atom id, the largest first.
   * Walked through what is left too, so a piece beyond another gone atom is found (deleting B and D
   * from A-B-C-D-E-F-G: from B, past C and the gone D, to E-F-G).
   */
  const heirs = (id: number): number[] => {
    const known = memo.get(id);
    if (known) return known;
    const seen = new Set<number>([id]), pieces = new Set<Piece>(), todo = [id];
    while (todo.length) {
      const x = todo.pop()!;
      for (const y of was.get(x) ?? []) {
        if (seen.has(y)) continue;
        seen.add(y);
        if (doc.atoms.has(y)) {
          const p = piece(y);
          if (pieces.has(p)) continue;
          pieces.add(p);
          // (on from each atom of that piece that was joined to another gone atom)
          for (const z of p.atoms) if (z !== y && !seen.has(z) && was.has(z)) { seen.add(z); todo.push(z); }
          // (y itself too: its own links to gone atoms)
          todo.push(y);
        } else if (gone.has(y)) todo.push(y);
      }
    }
    const out = [...pieces].sort((p, q) => q.size - p.size || p.lowest - q.lowest).map((p) => p.lowest);
    // (every gone atom of the same structure has the same heirs)
    for (const x of seen) if (gone.has(x)) memo.set(x, out);
    return out;
  };
  /** The atoms of a piece that were joined to a gone atom (made once a piece). */
  const goneAdjacent = new Map<Piece, number[]>();
  const goneNextTo = (p: Piece): number[] => {
    let l = goneAdjacent.get(p);
    if (!l) {
      l = [];
      for (const z of p.atoms) for (const y of was.get(z) ?? []) if (gone.has(y)) l.push(y);
      goneAdjacent.set(p, l);
    }
    return l;
  };
  /**
   * The pieces a gone atom's structure can be named by, largest first (lowest atom id on a tie): worked out once
   * for each set of heirs, which every gone atom of one structure shares. Each heirs list is walked once, however
   * many pieces reach it, so a long chain with every second atom erased past a cut is not quadratic.
   */
  const reach = new Map<number[], { all: Piece[]; own: Set<Piece> }>();
  const reachable = (hs: number[]): { all: Piece[]; own: Set<Piece> } => {
    const known = reach.get(hs);
    if (known) return known;
    const joined = hs.map((x) => piece(x));
    const own = new Set(joined), seen = new Set(joined);
    if (cut.length) {
      const next = cutLinks();
      // (the frames that hold what the gone atom was joined to: a piece they hold is not another frame's)
      const owners = new Set<number>();
      for (const p of joined) for (const f of heldBy().get(p) ?? []) owners.add(f);
      const blocked = (q: Piece): boolean => {
        for (const f of heldBy().get(q) ?? []) if (!owners.has(f)) return true;
        return false;
      };
      const queue = [...joined], expanded = new Set<number[]>();
      const take = (q: Piece): void => {
        if (seen.has(q) || blocked(q)) return;
        seen.add(q);
        queue.push(q);
      };
      for (let i = 0; i < queue.length; i++) {
        for (const q of next.get(queue[i]) ?? []) take(q);
        // (past a gone atom beyond a cut: A-B-C-D-E-F-G-H with C-D cut and G gone, from the piece D-F to H; each
        // list of heirs is gone through once)
        if (i >= joined.length) {
          for (const y of goneNextTo(queue[i])) {
            const l = heirs(y);
            if (expanded.has(l)) continue;
            expanded.add(l);
            for (const x of l) take(piece(x));
          }
        }
      }
    }
    const all = [...seen].sort((p, q) => q.size - p.size || p.lowest - q.lowest);
    const made = { all, own };
    reach.set(hs, made);
    return made;
  };
  /**
   * The atom of what is left of a gone atom's structure that names it now: the largest piece, counting a
   * piece beyond a bond taken out between atoms that stay as well (and on past another gone atom there, as
   * heirs does), not one a Smart Scheme frame holds unless the pieces joined to the gone atom are held by
   * that frame too, and not one `avoid` has (the pieces the same list names already; but a piece in `named`, which
   * the list names by an atom that stays, may be the gone atom's own piece again, so it is named once), else
   * the largest piece joined to the gone atom.
   */
  const heir = (id: number, avoid?: ReadonlySet<Piece>, named?: ReadonlySet<Piece>): number | undefined => {
    const hs = heirs(id);
    if (!hs.length) return undefined;
    const { all, own: whole } = reachable(hs);
    // (the pieces next to this atom itself, where it has any: one beyond another gone atom that the list names already is not its own)
    const next = new Set<Piece>((was.get(id) ?? []).filter((x) => doc.atoms.has(x)).map(piece));
    const own = next.size ? next : whole;
    // (a piece the list names by an atom that stays is the structure's piece it is joined to: named once; one only an
    // earlier erased atom of the list took is not taken again while another piece is left)
    for (const p of all) if (!avoid?.has(p) || (named?.has(p) && own.has(p))) return p.lowest;
    return piece(hs[0]).lowest;
  };
  /** The gone atoms of one structure, which have the same pieces left (heirs). */
  interface Group { gone: number[]; heirs: number[] }
  const groupOf = new Map<number, Group>();
  /** For each piece left, the groups of gone atoms whose structure it was part of (worked out once). */
  let joinedTo: Map<Piece, Group[]> | undefined;
  const goneJoinedTo = (): Map<Piece, Group[]> => {
    if (joinedTo) return joinedTo;
    joinedTo = new Map();
    // (one entry for each group, not for each gone atom: erasing every other atom of a long chain is quick)
    const byHeirs = new Map<number[], Group>();
    for (const g of gone) {
      const hs = heirs(g);
      let grp = byHeirs.get(hs);
      if (!grp) {
        grp = { gone: [], heirs: hs };
        byHeirs.set(hs, grp);
        for (const x of hs) {
          const p = piece(x), l = joinedTo.get(p);
          if (!l) joinedTo.set(p, [grp]); else if (l[l.length - 1] !== grp) l.push(grp);
        }
      }
      grp.gone.push(g);
      groupOf.set(g, grp);
    }
    return joinedTo;
  };
  /** A list of atom ids with each gone one swapped for an atom of what is left of its structure. */
  const swap = (ids: number[]): number[] => {
    const out: number[] = [], has = new Set<number>();
    const named = new Set<Piece>(ids.filter((id) => !gone.has(id) && doc.atoms.has(id)).map((id) => piece(id)));
    const stays = new Set(named);
    for (const id of ids) {
      const x = gone.has(id) ? heir(id, named, stays) : id;
      if (x !== undefined && !has.has(x)) { has.add(x); out.push(x); if (gone.has(id)) named.add(piece(x)); }
    }
    return out;
  };
  const names = (ids: number[]) => ids.some((id) => gone.has(id));
  /** Whether two step references name the same thing (two atoms of one structure do). */
  const sameStructure = (x: string, y: string): boolean => {
    if (x === y) return true;
    if (!/^a\d+$/.test(x) || !/^a\d+$/.test(y)) return false;
    const a = Number(x.slice(1)), b = Number(y.slice(1));
    // (as the drawing is now: a bond made in the change joins the two, so a role doesn't name one molecule twice)
    return doc.atoms.has(a) && doc.atoms.has(b) && (piece(a) === piece(b) || doc.fragmentOf(a).has(b));
  };

  // (worked out before any frame is changed, so what one frame takes in doesn't count against another)
  if (cut.length || gone.size) heldBy();
  /** Labels that went with their structures, let go of by the frames round them too. */
  const goneLabels = new Set<number>();
  for (const c of [...doc.captions.values()]) {
    const a = c.attach;
    if (!a || !names(a.atoms)) continue;
    const atoms = swap(a.atoms);
    // (a label whose structure is gone altogether goes too, in the same undo step)
    if (atoms.length) doc.updateCaption(c.id, { attach: { ...a, atoms } });
    else { doc.removeCaption(c.id); goneLabels.add(c.id); }
  }
  for (const s of [...doc.shapes.values()]) {
    // (a ring fill goes when one of its corners does: Fill Rings, chem/ring-fill.ts)
    if (s.kind === 'ring' && s.ring && names(s.ring)) { doc.removeShape(s.id); continue; }
    const f = s.frame;
    // (a Smart Scheme's frame: an atom gone anywhere in one of its structures may leave a piece outside it)
    if (f && (names(f.atoms) || f.captions.some((id) => goneLabels.has(id)) || (s.smart && (gone.size || cut.length)))) {
      // (a frame that lists atoms of the structure still there keeps them; a hand-drawn frame lets go of a
      // structure when every atom it named is gone)
      const kept = f.atoms.filter((id) => !gone.has(id));
      const atoms = [...kept], has = new Set<number>(kept);
      // a Smart Scheme's frame holds whole structures (each named by one or more of its atoms): every piece
      // left of a structure it held stays in it, so the rest of that species is not dropped from the scheme
      if (s.smart) {
        const inFrame = new Set(kept.map((id) => piece(id)));
        const named = new Set(f.atoms);
        // (a worklist: a piece taken into the frame queues the gone atoms that were joined to it and the pieces
        // a cut bond joins to it, so each is looked at once, whichever the order: A-B-C-D-E with A-B cut and C
        // gone, frame on A: B by the cut, then D-E by the gone C that B was joined to)
        const work: Piece[] = [...inFrame], tried = new Set<Group>();
        const takeFrom = (grp: Group): void => {
          const hs = grp.heirs;
          // (the frames that held this gone atom's structure as this one did: the atom named by them too, or the
          // piece still in the frame held by them; not a frame holding another piece of it)
          let owners: Set<number> | undefined;
          const ownersOf = (): Set<number> => {
            if (owners) return owners;
            owners = new Set<number>([s.id]);
            for (const o of smarts()) if (grp.gone.some((g) => o.names.has(g))) owners.add(o.id);
            for (const x of hs) { const q = piece(x); if (inFrame.has(q)) for (const id of holdersOf(q)) owners.add(id); }
            return owners;
          };
          for (const x of hs) {
            const p = piece(x);
            if (inFrame.has(p)) continue;
            // (not a piece another Smart Scheme frame holds: a species of its own)
            const by = heldBy().get(p), cl = claimed.get(p);
            if ((by && (by.size > 1 || !by.has(s.id))) || (cl && !cl.has(s.id))) continue;
            inFrame.add(p);
            if (!by) claimed.set(p, ownersOf());
            if (!has.has(x)) { has.add(x); atoms.push(x); }
            work.push(p);
          }
        };
        // (a gone atom the frame named itself)
        goneJoinedTo();
        for (const g of gone) if (named.has(g)) { const grp = groupOf.get(g)!; tried.add(grp); takeFrom(grp); }
        for (let i = 0; i < work.length; i++) {
          const p = work[i];
          // (a gone atom of a structure the frame held: joined before to this piece, now in the frame)
          for (const grp of goneJoinedTo().get(p) ?? []) if (!tried.has(grp)) { tried.add(grp); takeFrom(grp); }
          // a bond taken out between two atoms that stay: the piece it cut off stays in the scheme with the
          // piece in the frame, unless it is one another Smart Scheme frame holds (two species each held by a
          // frame, joined by the bond)
          if (cut.length) {
            for (const q of cutLinks().get(p) ?? []) {
              if (inFrame.has(q)) continue;
              const by = heldBy().get(q), cl = claimed.get(q);
              if ((by && (by.size > 1 || !by.has(s.id))) || (cl && !cl.has(s.id))) continue;
              inFrame.add(q);
              if (!by) claimed.set(q, holdersOf(p));
              work.push(q);
              if (!has.has(q.lowest)) { has.add(q.lowest); atoms.push(q.lowest); }
            }
          }
        }
      }
      if (atoms.length !== f.atoms.length || atoms.some((id, i) => id !== f.atoms[i]) || f.captions.some((id) => goneLabels.has(id))) {
        const frame: Frame = { ...f, atoms, ...(f.speciesAtoms ? { speciesAtoms: mapSpeciesAtoms(f.speciesAtoms, (id) => (gone.has(id) ? undefined : id)) } : {}), captions: s.plate?.mo ? f.captions : f.captions.filter((id) => !goneLabels.has(id)) };
        doc.updateShape(s.id, { frame: emptied(s, !atoms.length && !isDataFrame(s) ? { ...frame, atoms: madeInside(newOnes ??= newStructures(doc, before), (before.get('s' + s.id) as Shape | null | undefined) ?? s) } : frame) });
        changed.add(s.id);
      }
    }
  }
  const left = (id: number) => (gone.has(id) ? undefined : id);
  const morphNames = (m: MorphStep) =>
    m.pairs?.some((p) => names(p)) || m.shifts?.some((p) => names(p)) || m.slides?.some(([p, q]) => names(p) || names(q));
  for (const r of [...doc.arrows.values()]) {
    // (an animation's pairs, shifts and slides that lose an atom go: Animate Reaction)
    if (r.morph && morphNames(r.morph)) doc.updateArrow(r.id, { morph: turnMorphFor(r.morph, left) });
    const st = r.step;
    if (!st || !ROLE_LISTS.some((k) => st[k]?.some((x) => /^a\d+$/.test(x) && gone.has(Number(x.slice(1)))))) continue;
    const next: StepRoles = { ...st };
    for (const k of ROLE_LISTS) {
      const l = st[k];
      if (!l) continue;
      const out: string[] = [];
      // (the pieces this list names by an atom that stays: a gone atom is named by another piece if it can be)
      const named = new Set<Piece>();
      for (const x of l) { const n = /^a\d+$/.test(x) ? Number(x.slice(1)) : NaN; if (doc.atoms.has(n)) named.add(piece(n)); }
      const stays = new Set(named);
      for (const x of l) {
        const id = /^a\d+$/.test(x) ? Number(x.slice(1)) : NaN;
        const h = gone.has(id) ? heir(id, named, stays) : undefined;
        if (h !== undefined) named.add(piece(h));
        const ref = gone.has(id) ? (h !== undefined ? 'a' + h : null) : x;
        // (a structure named twice once a piece of it is gone, by its old and its new name, is named once)
        if (ref !== null && !out.some((y) => sameStructure(y, ref))) out.push(ref);
      }
      (next as unknown as Record<string, string[]>)[k] = out;
    }
    doc.updateArrow(r.id, { step: next });
  }
}


/**
 * A frame whose last member has just gone is marked as emptied (Frame.empty), so a file opened again does
 * not fill it with what lies in its box. Not one drawn from data, which is drawn again from it.
 */
function emptied(s: Shape, f: Frame): Frame {
  const none = [f.atoms, f.captions, f.arrows, f.shapes].every((l) => !l?.length);
  return none && !isDataFrame(s) ? { ...f, empty: true } : f;
}

/**
 * The atoms this change made whose whole structure is new, with its middle in the shape's box: what the
 * structures of a frame that lost them all were swapped for (a larger one reaches out of the box, which is
 * fitted to it afterwards). `s`: the shape as it was before the change, as the editor has by now fitted a
 * frame that holds a caption too to the caption alone.
 */
function madeInside(made: readonly NewStructure[], s: Shape): number[] {
  const x1 = Math.min(s.x1, s.x2), x2 = Math.max(s.x1, s.x2), y1 = Math.min(s.y1, s.y2), y2 = Math.max(s.y1, s.y2);
  return made.filter(({ x, y }) => x >= x1 && x <= x2 && y >= y1 && y <= y2).flatMap((m) => m.atoms);
}

/** A structure this change made, all of whose atoms are new, and its middle. */
interface NewStructure { atoms: number[]; x: number; y: number }

/** Every one of them, in the order they were made. */
function newStructures(doc: Doc, before: ReadonlyMap<string, Entity | null>): NewStructure[] {
  const out: NewStructure[] = [], seen = new Set<number>();
  for (const [key, was] of before) {
    if (key[0] !== 'a' || was) continue;
    const id = Number(key.slice(1));
    if (seen.has(id) || !doc.atoms.has(id)) continue;
    const whole = [...doc.fragmentOf(id)];
    for (const x of whole) seen.add(x);
    if (!whole.every((x) => before.get('a' + x) === null)) continue;
    let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
    for (const x of whole) { const a = doc.atoms.get(x)!; l = Math.min(l, a.x); r = Math.max(r, a.x); t = Math.min(t, a.y); b = Math.max(b, a.y); }
    out.push({ atoms: whole, x: (l + r) / 2, y: (t + b) / 2 });
  }
  return out;
}

/**
 * Texts, arrows and shapes a change took away let go of by what lists them: a frame's captions,
 * arrows and shapes, and a reaction step's 'c<id>' and 's<id>' roles (chem/reaction.ts), so a file
 * saved after Delete doesn't keep ids of things that are gone (coordinators #1065, from #1058).
 */
function forgetGoneParts(doc: Doc, gone0: { c: Set<number>; r: Set<number>; s: Set<number> }, changed: Set<number>, before: ReadonlyMap<string, Entity | null>): void {
  const gone = { c: gone0.c, r: new Set(gone0.r), s: gone0.s };
  // (a list a damaged file or script left out stays as it is)
  const keep = (l: number[], g: Set<number>) => (g.size && Array.isArray(l) && l.some((id) => g.has(id)) ? l.filter((id) => !g.has(id)) : l);
  for (const sh of [...doc.shapes.values()]) {
    const f = sh.frame;
    if (!f) continue;
    let plate = sh.plate;
    const mo = plate?.mo;
    // (an MO diagram's energy arrow: the longest upright arrow with one head, at least half as tall as the diagram, as
    // drawMo makes it however it was moved since; the electrons are short upright arrows too, with the width the file
    // may have dropped, and the splitting arrows have a head at each end; none that long: no arrow is taken for it)
    let axisArrow: number | undefined;
    if (mo?.axis && plate) {
      let longest = plate.h / 2;
      for (const id of f.arrows) {
        const a = doc.arrows.get(id) ?? (before.get('r' + id) as Arrow | null | undefined);
        if (!a || a.tail.x !== a.head.x || a.tailStyle !== 'none' || a.headStyle !== 'full') continue;
        const len = Math.abs(a.head.y - a.tail.y);
        if (len >= longest && (axisArrow === undefined || len > longest || id < axisArrow)) { longest = len; axisArrow = id; }
      }
    }
    if (mo && (f.captions.some((id) => gone.c.has(id)) || (axisArrow !== undefined && gone.r.has(axisArrow)))) {
      // an MO diagram's texts are named by their place in its list (moCaptionRoles, design/mo.ts), which a
      // file keeps only as the texts there are: so a text taken out leaves its name or title empty in the
      // diagram too (the same texts, in the same places, whatever is saved and opened again)
      const roles = moCaptionRoles(mo);
      const levels = mo.levels.map((l) => ({ ...l })), titles = [...mo.titles] as typeof mo.titles;
      let axis = mo.axis;
      // (the arrow itself erased: not drawn again with the next redraw either)
      if (axisArrow !== undefined && gone.r.has(axisArrow)) axis = false;
      f.captions.forEach((id, i) => {
        const role = roles[i];
        // (the energy arrow itself erased: its text goes with it, in the same step)
        if (role && 'axis' in role && !gone.c.has(id) && axisArrow !== undefined && gone.r.has(axisArrow) && doc.captions.has(id)) { doc.removeCaption(id); gone.c.add(id); }
        if (!gone.c.has(id) || !role) return;
        // (a level keeps its name, which the orbitals made from it are found by, and only stops drawing it)
        if ('level' in role) levels[role.level].noText = true;
        else if ('title' in role) titles[role.title] = '';
        else {
          // (the energy arrow's text erased: its arrow goes in the same step, not with some later redraw)
          axis = false;
          if (axisArrow !== undefined && doc.arrows.has(axisArrow)) { doc.removeArrow(axisArrow); gone.r.add(axisArrow); }
        }
      });
      plate = { ...plate!, mo: { ...mo, levels, titles, axis } };
    }
    const captions = keep(f.captions, gone.c), arrows = keep(f.arrows, gone.r), shapes = keep(f.shapes, gone.s);
    if (captions !== f.captions || arrows !== f.arrows || shapes !== f.shapes) { doc.updateShape(sh.id, { frame: emptied(sh, { ...f, captions, arrows, shapes }), ...(plate !== sh.plate ? { plate } : {}) }); changed.add(sh.id); }
  }
  // (a role as reaction steps write one: 'c' or 's' and the id's digits, nothing else)
  const goneRef = (x: unknown) => {
    const m = typeof x === 'string' ? /^([cs])(\d+)$/.exec(x) : null;
    return !!m && (m[1] === 'c' ? gone.c : gone.s).has(Number(m[2]));
  };
  const listed = (l: unknown): l is string[] => Array.isArray(l);
  for (const r of [...doc.arrows.values()]) {
    // (a cycle's small reagent arrow whose step's arrow is gone is an arrow of its own, still a plain one: with a
    // head and a curve it would otherwise become a mechanism arrow, which Push Electrons reads)
    if (r.reagentFor !== undefined && gone.r.has(r.reagentFor)) {
      const own: Arrow = { ...r, reagentFor: undefined };
      doc.updateArrow(r.id, { reagentFor: undefined, ...(arrowKind(own) !== 'plain' && arrowKind(r) === 'plain' ? { kind: 'plain' as const } : {}) });
    }
    const st = r.step;
    if (!st || !ROLE_LISTS.some((k) => listed(st[k]) && st[k]!.some(goneRef))) continue;
    const next: StepRoles = { ...st };
    for (const k of ROLE_LISTS) { const l = st[k]; if (listed(l)) (next as unknown as Record<string, string[]>)[k] = l.filter((x) => !goneRef(x)); }
    doc.updateArrow(r.id, { step: next });
  }
}
