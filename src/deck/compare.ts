// Review > Compare for slides (PowerPoint's Compare Presentations): the differences between this
// deck and another version of it (a reviewer's copy, say), slide by slide, each to accept into
// this deck or reject. Slides are matched by their titles, in order (the longest run of titles
// the two decks share), then by place between those; a slide only in the other version is one
// to insert, a slide only in this one is one to delete, and a matched slide that differs lists
// what differs: its title, text, structures, pictures, charts, shapes, layout and notes.

import type { Contents, Caption, Atom, Bond, Media, Shape, Arrow, ParaStyle, TextRun } from '../model';
import type { Anim, AnimTarget, Transition } from './animation';
import type { Background } from './background';
import type { NotesKept, SlideHF } from './deck';
import type { CanvasData } from './canvas';
import { relinkValues, slideOfLink } from '../links';
import { notesCharLooks, notesLookKey, type NotesLook } from './notes-look';
import { commentPlace, type CommentNote, type PinnedComment } from '../document/comments';
import { keyAsSaved } from './canvas';
import { enhancedCenters, outsideValence } from '../model';
import { keptHash } from '../long-hash';
import { SKIP_ATTRS } from '../io/native-print';
import { parseNoDoctype } from '../io/xml';
import { slideTableStyle, styleLineColor } from './table-styles';

/**
 * Metals whose four-coordinate complexes are square planar, as d8 ions: Ni(II), Pd(II), Pt(II),
 * Rh(I), Ir(I), Au(III) (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., Pearson 2014,
 * §9.3.2 and §10.6). A tetrahedral Ni(II) complex drawn flat in another order still reads as changed.
 */
const SQUARE_PLANAR = new Set([28, 45, 46, 77, 78, 79]);

/** A slide as compared: its layout, what is on it, and its speaker notes. */
export interface SlideView {
  layout: string; contents: Contents; notes: string;
  /** The number links to it name it by in its deck (not given: links are compared as they are). */
  id?: number;
  /** Its transition, animations, whether it is hidden in the slide show, its own background and whether it hides the background graphics (not given: not compared). */
  show?: { transition?: Transition; anims?: Anim[]; hidden?: boolean; background?: Background; hideGraphics?: boolean; hf?: SlideHF };
  /**
   * What else Accept brings over with the slide (not given: not compared): its comments, the
   * references it cites and how they look, its canvas keyframes and its speaker notes' formatting.
   */
  extra?: { comments?: PinnedComment[]; /** Each reference the slide shows, as it is (not its id in its deck). */ refs?: unknown[]; refLook?: unknown; refList?: unknown; canvas?: CanvasData; notesLook?: NotesLook; notesKept?: NotesKept; ownItems?: boolean };
}

export type SlideChange =
  /** A slide only in the other version: inserted after this deck's slide `after` (-1: at the start). */
  | { kind: 'inserted'; theirs: number; after: number; title: string; details: string[] }
  /** A slide only in this deck. */
  | { kind: 'deleted'; mine: number; title: string; details: string[] }
  /** A slide in both that differs. */
  | { kind: 'changed'; mine: number; theirs: number; title: string; details: string[] };

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const plain = (c: Pick<Caption, 'runs'>) => c.runs.map((r) => r.text).join('').replace(/\s+/g, ' ').trim();
const quote = (s: string) => `"${s.length > 40 ? s.slice(0, 38) + '…' : s}"`;

/** A slide's title (its title placeholder's text), or ''. */
export function slideTitle(c: Contents): string {
  const t = c.captions.find((x) => x.ph === 'title');
  return t ? plain(t) : '';
}

/** Pairs of indices the two lists share, in order (the longest common run of equal keys); empty keys never match. */
function commonRun(a: string[], b: string[]): [number, number][] {
  // (what the two begin and end with alike is told without the table, which grows with the product of the two: two copies of a long deck)
  let from = 0, end = 0;
  while (from < Math.min(a.length, b.length) && a[from] === b[from]) from++; // bounded: up to the shorter list
  while (end < Math.min(a.length, b.length) - from && a[a.length - 1 - end] === b[b.length - 1 - end]) end++; // bounded: up to the shorter list
  if (from || end) {
    const alike = (k: number, d: number): [number, number][] => (a[k] ? [[k, k + d]] : []);
    return [
      ...a.slice(0, from).flatMap((_, k) => alike(k, 0)),
      ...commonRun(a.slice(from, a.length - end), b.slice(from, b.length - end)).map(([i, j]): [number, number] => [i + from, j + from]),
      ...a.slice(a.length - end).flatMap((_, k) => alike(a.length - end + k, b.length - a.length)),
    ];
  }
  const n = a.length, m = b.length;
  const L: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    L[i][j] = a[i] && a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  }
  const out: [number, number][] = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[i] && a[i] === b[j]) { out.push([i, j]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  }
  return out;
}

/** Every slide of `mine` and `theirs` matched up: pairs, and the slides only one of them has. */
export function matchSlides(mine: SlideView[], theirs: SlideView[]): { pairs: [number, number][]; onlyMine: number[]; onlyTheirs: { theirs: number; after: number }[] } {
  const anchors = commonRun(mine.map((s) => norm(slideTitle(s.contents))), theirs.map((s) => norm(slideTitle(s.contents))));
  const pairs: [number, number][] = [], onlyMine: number[] = [], onlyTheirs: { theirs: number; after: number }[] = [];
  let i = 0, j = 0;
  for (const [ai, aj] of [...anchors, [mine.length, theirs.length] as [number, number]]) {
    // between two matched titles: slides paired by place, the rest added or taken out
    const gm = ai - i, gt = aj - j, both = Math.min(gm, gt);
    for (let k = 0; k < both; k++) pairs.push([i + k, j + k]);
    for (let k = both; k < gm; k++) onlyMine.push(i + k);
    for (let k = both; k < gt; k++) onlyTheirs.push({ theirs: j + k, after: i + both - 1 });
    if (ai < mine.length) pairs.push([ai, aj]);
    i = ai + 1; j = aj + 1;
  }
  pairs.sort((a, b) => a[0] - b[0]);
  return { pairs, onlyMine, onlyTheirs };
}

/** A short text standing for a longer one (so the make-up of a neighbourhood stays short). */
function hashOf(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

/** Bond displays that run one way (a wedge's narrow end is its first atom): swapping the ends is a different bond. */
const DIRECTED = new Set(['wedge', 'hashWedge', 'hollowWedge', 'wavyWedge', 'dative']);

/** How far a wedge (+1) or hash (-1) bond takes its far atom toward the viewer, seen from its narrow end; 0 for any other bond. */
const UP: Record<string, number> = { wedge: 1, hollowWedge: 1, hashWedge: -1 };

/** Where a ring-fusion hydrogen drawn as a mark on its atom points: a dot toward the viewer (+1), a dash away (-1). */
const H_UP: Record<string, number> = { dot: 1, dash: -1 };

/**
 * A structure's make-up, to tell structures apart: each atom's element or label, charge, isotope and
 * radical, and how the atoms are joined (each bond's order and kind, wedge or hash with its
 * direction), so that isomers and a wedge turned to a hash are different structures. Atoms are
 * told apart by their surroundings, a few steps out, as a Morgan or Weisfeiler-Lehman pass does.
 * A wedged or hashed centre adds its hand (the parity of its neighbours in 3-D), folded into its
 * atom so the centres' hands relative to each other count too: its mirror image, two of its
 * substituents swapped or a diastereomer is a change, and the same molecule turned round, moved,
 * drawn with longer or shorter bonds, flipped over with its wedges turned to hashes, or with its
 * wedge on another bond of the same centre is not. Centres alike until one atom is singled out (round
 * a ring) get hands that way; a centre with five or six bonds is told by its cis and trans ligands.
 */
function structureKeys(c: Contents): { key: string; x: number; y: number; look: string; told: Map<number, string> }[] {
  const byId = new Map<number, Atom>(c.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, number[]>();
  for (const b of c.bonds) {
    adj.set(b.a1, [...(adj.get(b.a1) ?? []), b.a2]);
    adj.set(b.a2, [...(adj.get(b.a2) ?? []), b.a1]);
  }
  const seen = new Set<number>();
  const out: { key: string; x: number; y: number; look: string; told: Map<number, string> }[] = [];
  for (const a of c.atoms) {
    if (seen.has(a.id)) continue;
    const frag: Atom[] = [];
    const stack = [a.id];
    seen.add(a.id);
    while (stack.length) {
      const id = stack.pop()!;
      const at = byId.get(id);
      if (at) frag.push(at);
      for (const k of adj.get(id) ?? []) if (!seen.has(k)) { seen.add(k); stack.push(k); }
    }
    const ids = new Set(frag.map((x) => x.id));
    const bonds = c.bonds.filter((b) => ids.has(b.a1) && ids.has(b.a2) && byId.has(b.a1) && byId.has(b.a2));
    const around = new Map<number, Bond[]>();
    for (const b of bonds) for (const id of [b.a1, b.a2]) around.set(id, [...(around.get(id) ?? []), b]);
    const apart = centersApart(frag, around);
    // the key, with atoms singled out in turn (`marks`, to tell apart neighbours that are alike, below); `left`: the neighbours still
    // alike round a wedged centre that got no hand, the atoms of one such kind (null when there are none)
    // (what tells each atom apart with none singled out: for its look, structureLook)
    let told = new Map<number, string>();
    const solve = (marks: number[]): { key: string; left: number[] | null } => {
      /** The hydrogen a ring-fusion mark on this atom shows: toward the viewer (1), away (-1), or none that makes a stereocenter (0). */
      // (only on an atom with three bonds, as the rest of the program reads it: a mark left on an atom that has since had a
      // fourth bond is no hydrogen, and would make a fifth neighbour; one of whose three is a hydrogen, ionic, dative or partial bond has
      // two bonds of its own and two hydrogens, no hand, and a carbon with a double bond among them has none either. P=O and S=O centres do)
      const hOf = (x: Atom): number => {
        const ring = around.get(x.id) ?? [];
        return ring.length === 3 && (x.z !== 6 || ring.every((b) => b.order === 1 && !outsideValence(b))) ? H_UP[x.hDot ?? ''] ?? 0 : 0;
      };
      // each atom starts as what it is; each step adds what it is joined to, and how
      // (the charge whether or not the atom has a label: Fe and Fe²⁺, a CO₂ label and CO₂•⁻, are different)
      // a mark that makes no hand (on an atom with two bonds of its own, so two hydrogens): which atoms have one, not whether it is a
      // dot or a dash, as one hydrogen is up and the other down either way. Not one left behind on an atom with four bonds, no hydrogen
      const marked = (x: Atom): boolean => !!H_UP[x.hDot ?? ''] && !hOf(x) && (around.get(x.id) ?? []).length <= 3;
      let sig = new Map<number, string>(frag.map((x) => [x.id, `${marked(x) ? '|H' : ''}${x.label ?? x.z}${x.charge ? `(${x.charge})` : ''}${x.isotope ? `^${x.isotope}` : ''}${x.radical ? `.${x.radical}` : ''}${x.enhStereo ? `&${x.enhStereo.type}` : ''}${marks.includes(x.id) ? `#${marks.indexOf(x.id)}` : ''}`]));
      // (a wedge, a hollow wedge and a hash are plain bonds here: which way they point is in the hands worked out below, so the same molecule
      // flipped over with its wedges turned to hashes, or with its wedge put on another bond of the same centre, has the same make-up)
      const stereo = (b: Bond): boolean => UP[b.display] !== undefined;
      const signs = new Map<number, string>();
      const flat = new Set<number>();
      const poly = new Set<number>();
      // (once the hands are worked out, a wedge or hash from an atom that got none is kept as drawn; a hollow wedge is a wedge)
      let done = false;
      // (a centre whose faces are told relative to its neighbours' (`related`, below) needs no wedge as drawn either)
      const related = new Set<number>();
      const plain = (b: Bond): boolean => stereo(b) && (!done || signs.has(b.a1) || flat.has(b.a1) || poly.has(b.a1) || related.has(b.a1));
      /** An atom with no hand and no other telling of its faces. */
      const handless = (x: Atom): boolean => !signs.has(x.id) && !flat.has(x.id) && !poly.has(x.id) && !related.has(x.id);
      // (`over`: with every mark kept as drawn turned over, the same drawing seen from behind)
      let over = false;
      const look = (b: Bond): string => {
        const as = b.display === 'hollowWedge' ? 'wedge' : b.display;
        return over && UP[as] ? (as === 'wedge' ? 'hashWedge' : 'wedge') : as;
      };
      const edge = (b: Bond, from: number): string => {
        const other = from === b.a1 ? b.a2 : b.a1;
        if (plain(b)) return `${b.order}solid${sig.get(other)}`;
        const dir = DIRECTED.has(b.display) ? (from === b.a1 ? '>' : '<') : '';
        return `${b.order}${look(b)}${dir}${sig.get(other)}`;
      };
      // until the atoms stop being told further apart (at most as many steps as there are atoms: a chain's two ends can be that far from what sets them apart)
      const refine = () => {
        let kinds = new Set(sig.values()).size;
        for (let round = 0; round < frag.length; round++) {
          const next = new Map<number, string>();
          for (const x of frag) next.set(x.id, hashOf(`${sig.get(x.id)}(${(around.get(x.id) ?? []).map((b) => edge(b, x.id)).sort().join(',')})`));
          sig = next;
          const now = new Set(sig.values()).size;
          if (now === kinds) break;
          kinds = now;
        }
      };
      refine();
      // a wedged or hashed centre's hand: its neighbours in order of what they are (all told apart), each as a direction (a wedge's far atom out
      // of the page, a hash's into it), and which way round they go in three dimensions (the sign of the parity; a mirror image goes the other
      // way). Each hand is folded into its atom and the atoms told apart again, so the centres' hands relative to each other count (a
      // diastereomer), and a centre whose neighbours were alike until then (round a ring) can get its own.
      // a wedged centre's neighbours, each as a direction (a wedge's far end out of the page, a hash's into it)
      const vectors = (x: Atom) => {
        const ring = around.get(x.id) ?? [];
        const up = (b: Bond) => (b.a1 === x.id ? UP[b.display] ?? 0 : 0);
        // (a ring-fusion hydrogen drawn as a dot (toward the viewer) or a dash (away) is a neighbour straight out of or into the page)
        const h = hOf(x);
        // the bonds drawn in the plane lean a hair away from the wedges (as they do in three dimensions), so a centre drawn with two of
        // them in a straight line (a T) still has a hand, the one it has drawn a hair short of straight (as the chemistry engine reads it)
        const lean = -1e-6 * Math.sign(ring.reduce((t, b) => t + up(b), h));
        const near = ring.map((b) => {
          const n = byId.get(b.a1 === x.id ? b.a2 : b.a1)!;
          // (each neighbour one step away: how long a bond is drawn says nothing about the hand)
          const d = Math.hypot(n.x - x.x, n.y - x.y) || 1;
          return { id: n.id, s: sig.get(n.id)!, v: [(n.x - x.x) / d, (n.y - x.y) / d, up(b) || lean], z: up(b) };
        });
        // ('H' is no make-up an atom gets: those are hashes, in lower case and digits)
        if (h) near.push({ id: -1, s: 'H', v: [0, 0, h], z: h });
        // (two bonds in the plane within a few degrees of a straight line are drawn straight: a T, whichever way it is a hair off)
        for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
          const p = near[i], q = near[j];
          if (p.z || q.z || p.v[0] * q.v[0] + p.v[1] * q.v[1] > -Math.cos((2.5 * Math.PI) / 180)) continue;
          const ux = p.v[0] - q.v[0], uy = p.v[1] - q.v[1], d = Math.hypot(ux, uy);
          p.v = [ux / d, uy / d, lean];
          q.v = [-ux / d, -uy / d, lean];
        }
        return near;
      };
      /** The volume of neighbours in this order: three (a hydrogen not drawn) with the centre; four with each other. */
      const volume = (v: number[][]) => {
        const [a, b, c] = v.length === 3 ? v : v.slice(1).map((p) => p.map((t, k) => t - v[0][k]));
        return a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
      };
      /** A centre with a wedge or hash of its own, three or four bonds, and no hand yet. */
      const open = (x: Atom) => {
        const ring = around.get(x.id) ?? [];
        return !signs.has(x.id) && !flat.has(x.id) && !poly.has(x.id) && ring.length >= 3 && (ring.some((b) => b.a1 === x.id && stereo(b)) || !!hOf(x));
      };
      const hands = () => {
        for (let pass = 0; pass < frag.length; pass++) {
          let found = false;
          for (const x of frag) {
            if (!open(x)) continue;
            // (five or six bonds, a metal's: told by which ligands are cis and trans, below)
            if ((around.get(x.id) ?? []).length > 4) { poly.add(x.id); continue; }
            const near = vectors(x).sort((p, q) => (p.s < q.s ? -1 : p.s > q.s ? 1 : 0));
            // (neighbours that are alike make no hand, yet: either could be told as the other)
            if (near.some((n, k) => k > 0 && n.s === near[k - 1].s)) continue;
            const det = volume(near.map((n) => n.v));
            // (drawn so that no volume shows at all, a wedge and a hash in one straight line through the centre: told by the way round
            // instead, below; a T has its hand from the lean above)
            if (Math.abs(det) <= 1e-12) { flat.add(x.id); continue; }
            signs.set(x.id, det > 0 ? '+' : '-');
            found = true;
          }
          if (!found) break;
          sig = new Map(frag.map((x) => [x.id, signs.has(x.id) ? hashOf(`${sig.get(x.id)}@${signs.get(x.id)}`) : sig.get(x.id)!]));
          refine();
        }
      };
      hands();
      // Two such centres bonded to each other, their neighbours alike (round a ring): the hand of each taken with the other first and
      // the rest in order of what they are, and the two multiplied: the same for both faces of the pair (cis) or not (trans), however
      // the ring is drawn or numbered. Folded into the atoms, it tells a ring's odd centre (one hashed among wedges) and those near it
      // apart, so they can get hands of their own.
      for (let step = 0; step < 3; step++) {
        const left = frag.filter(open);
        const at = new Set(left.map((x) => x.id));
        const hand = (x: Atom, first: number): number => {
          const near = vectors(x);
          const rest = near.filter((n) => n.id !== first).sort((p, q) => (p.s < q.s ? -1 : p.s > q.s ? 1 : 0));
          if (rest.some((n, k) => k > 0 && n.s === rest[k - 1].s)) return 0;
          const det = volume([near.find((n) => n.id === first)!, ...rest].map((n) => n.v));
          return Math.abs(det) <= 1e-12 ? 0 : Math.sign(det);
        };
        const rel = new Map<number, string[]>();
        for (const x of left) for (const b of around.get(x.id) ?? []) {
          const y = b.a1 === x.id ? b.a2 : b.a1;
          if (!at.has(y) || y < x.id) continue;
          const r = hand(x, y) * hand(byId.get(y)!, x.id);
          if (!r) continue;
          related.add(x.id);
          related.add(y);
          rel.set(x.id, [...(rel.get(x.id) ?? []), `${sig.get(y)}${r > 0 ? '=' : '~'}`]);
          rel.set(y, [...(rel.get(y) ?? []), `${sig.get(x.id)}${r > 0 ? '=' : '~'}`]);
        }
        if (!rel.size) break;
        sig = new Map(frag.map((x) => [x.id, rel.has(x.id) ? hashOf(`${sig.get(x.id)}%${rel.get(x.id)!.sort().join(',')}`) : sig.get(x.id)!]));
        refine();
        const before = signs.size + flat.size;
        hands();
        if (signs.size + flat.size === before) break;
      }
      // the neighbours still alike round a wedged centre with no hand: the kind of them told first
      let left: number[] | null = null;
      for (const x of frag) {
        const ring = around.get(x.id) ?? [];
        if (signs.has(x.id) || flat.has(x.id) || poly.has(x.id) || ring.length < 3 || !(ring.some((b) => b.a1 === x.id && stereo(b)) || hOf(x))) continue;
        const kinds = ring.map((b) => sig.get(b.a1 === x.id ? b.a2 : b.a1)!).sort();
        const alike = kinds.find((k, i) => i > 0 && k === kinds[i - 1]);
        if (alike !== undefined && (left === null || alike < sig.get(left[0])!)) left = frag.filter((y) => sig.get(y.id) === alike).map((y) => y.id);
      }
      // (while some are still alike, a wedge or hash from such a centre is kept as drawn, so where they sit still counts: the key used
      // when no more can be singled out)
      done = true;
      // a centre with five or six bonds: which ligands are trans to which (opposite, in three dimensions, a wedge's far end out of the
      // page), and the turn of each three told apart (a mirror image turns each the other way; an arrangement that is its own mirror
      // image, MA5 or mer-MA3B3, has no three told apart, so it is the same flipped over)
      const ligands = (id: number): string => {
        const x = byId.get(id)!;
        const ls = (around.get(id) ?? []).map((b) => {
          const n = byId.get(b.a1 === id ? b.a2 : b.a1)!;
          const d = Math.hypot(n.x - x.x, n.y - x.y) || 1;
          const v = [(n.x - x.x) / d, (n.y - x.y) / d, b.a1 === id ? UP[b.display] ?? 0 : 0];
          const len = Math.hypot(v[0], v[1], v[2]);
          return { s: sig.get(n.id)!, v: v.map((t) => t / len) };
        });
        const out: string[] = [];
        const dot = (p: number[], q: number[]) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
        // (each ligand told by what it is and what it is trans to, so the three of an all-cis MA2B2C2 are told apart)
        const tag = ls.map((l, i) => `${l.s}/${ls.filter((m, j) => j !== i && dot(l.v, m.v) < -0.8).map((m) => m.s).sort().join('+')}`);
        for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) {
          out.push(`${[ls[i].s, ls[j].s].sort().join('-')}${dot(ls[i].v, ls[j].v) < -0.8 ? 't' : 'c'}`);
          for (let k = j + 1; k < ls.length; k++) {
            const t = [i, j, k].map((n) => ({ s: tag[n], v: ls[n].v })).sort((p, q) => (p.s < q.s ? -1 : p.s > q.s ? 1 : 0));
            if (t[0].s === t[1].s || t[1].s === t[2].s) continue;
            const [a, b, c] = t.map((l) => l.v);
            const det = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
            if (Math.abs(det) > 1e-6) out.push(`${t.map((l) => l.s).join('-')}${det > 0 ? '+' : '-'}`);
          }
        }
        return out.sort().join(',');
      };
      // a centre drawn with no volume (a wedge and a hash in one line): its neighbours as they go round it, with the wedged and hashed ones
      // marked (a mirror image goes round the other way)
      const goRound = (id: number) => {
        const x = byId.get(id)!;
        const round = (around.get(id) ?? []).map((b) => {
          const n = byId.get(b.a1 === id ? b.a2 : b.a1)!;
          const mark = b.a1 === id && stereo(b) ? (UP[b.display] > 0 ? 'w' : 'h') : '';
          return { turn: Math.atan2(n.y - x.y, n.x - x.x), tag: `${sig.get(n.id)}${mark ? `:${mark}` : ''}` };
        }).sort((p, q) => p.turn - q.turn).map((e) => e.tag);
        // (a hydrogen drawn as a dot or a dash points straight out of or into the page: marked too, on each neighbour alike)
        const h = hOf(x);
        if (h) round.forEach((t, k) => { if (!/:[wh]$/.test(t)) round[k] = `${t}:${h > 0 ? 'w' : 'h'}`; });
        // (the same, flipped over with its wedges turned to hashes, goes round the other way with the marks turned)
        const behind = [...round].reverse().map((t) => t.replace(/:([wh])$/, (_, m: string) => (m === 'w' ? ':h' : ':w')));
        return `${sig.get(id)}@${[round, behind].flatMap((r) => r.map((_, k) => [...r.slice(k), ...r.slice(0, k)].join(','))).sort()[0]}`;
      };
      // a metal known to be square planar with four ligands (d8 Ni, Pd, Pt, Rh, Ir, Au) and no wedge
      // or hash of its own, drawn flat (cis- and trans-PtCl2(NH3)2): its neighbours as they go round
      // it, so cis and trans differ, the same turned or flipped over. Any other metal drawn flat, a
      // tetrahedral [ZnCl2Br2]2- or an octahedral complex, has no geometry read from the drawing, as a
      // carbon drawn as a cross is a tetrahedral centre, its plain bonds no stereo
      const planar = () => frag.filter((x) => {
        const ring = around.get(x.id) ?? [];
        return ring.length === 4 && SQUARE_PLANAR.has(x.z) && !ring.some((b) => b.a1 === x.id && stereo(b)) && new Set(ring.map((b) => sig.get(b.a1 === x.id ? b.a2 : b.a1))).size > 1;
      }).map((x) => `sq${goRound(x.id)}`);
      // a double bond's two sides: the substituents on the same side of it (cis) or opposite sides (trans), when each end has substituents that differ
      const geometry = (b: Bond): string => {
        if (b.order !== 2) return '';
        const u = byId.get(b.a1)!, v = byId.get(b.a2)!;
        const side = (from: Atom, to: Atom): number | null => {
          const subs = (around.get(from.id) ?? []).filter((x) => x !== b).map((x) => byId.get(x.a1 === from.id ? x.a2 : x.a1)!);
          if (!subs.length || subs.length > 2) return null;
          // (substituents that are alike are no stereo: either could be told as the one)
          if (subs.length === 2 && sig.get(subs[0].id) === sig.get(subs[1].id)) return null;
          const n = subs.length === 1 ? subs[0] : sig.get(subs[0].id)! < sig.get(subs[1].id)! ? subs[0] : subs[1];
          return Math.sign((to.x - from.x) * (n.y - from.y) - (to.y - from.y) * (n.x - from.x));
        };
        const p = side(u, v), q = side(v, u);
        // (seen from each end the axis runs the other way, so the same side is the opposite sign)
        return p && q ? (p === -q ? 'c' : 't') : '';
      };
      const written = (): string => {
        const turns = [...flat].map(goRound).concat([...poly].map((id) => `${sig.get(id)}@${ligands(id)}`), planar()).sort().join(';');
        const atoms = frag.map((x) => sig.get(x.id)).sort().join(',');
        const joins = bonds.map((b) => {
          const p = sig.get(b.a1)!, q = sig.get(b.a2)!;
          // (a wedge or hash from a centre with a hand is told by the hand: a plain bond here; from anywhere else, as drawn)
          if (plain(b)) return [p, q].sort().join(`${b.order}solid`);
          return DIRECTED.has(b.display) ? `${p}${b.order}${look(b)}>${q}` : `${[p, q].sort().join(`${b.order}${b.display}${geometry(b)}`)}`;
        }).sort().join(',');
        return `${atoms}|${joins}${turns ? `|${turns}` : ''}${stereoGroups(frag, sig, apart)}`;
      };
      // a hydrogen drawn as a dot or a dash on such a centre is kept as drawn too, and then the same drawing seen from behind, every one of
      // these marks turned over together, is the same structure: the side whose marks come first in order is the one written, and only
      // when both sides read alike (each mark with its opposite on an atom like its own) are both worked out, for the lesser
      const dots = left ? frag.filter((x) => hOf(x) && handless(x)) : [];
      if (!dots.length) {
        if (left) refine();
        if (!marks.length) told = sig;
        return { key: written(), left };
      }
      const base = sig;
      // (the same whichever side is written)
      if (!marks.length) told = base;
      const side = (turned: boolean): string => {
        const t = turned ? -1 : 1;
        return [...dots.map((x) => `${base.get(x.id)}h${hOf(x) * t}`), ...bonds.flatMap((b) => (stereo(b) && !plain(b) ? [`${base.get(b.a1)}>${base.get(b.a2)}w${UP[b.display] * t}`] : []))].sort().join(',');
      };
      const asDrawn = side(false), behind = side(true);
      const keyOf = (turned: boolean): string => {
        over = turned;
        sig = new Map(base);
        for (const x of dots) sig.set(x.id, hashOf(`${base.get(x.id)}h${hOf(x) * (turned ? -1 : 1)}`));
        refine();
        return written();
      };
      return { key: asDrawn === behind ? [keyOf(false), keyOf(true)].sort()[0] : keyOf(behind < asDrawn), left };
    };
    // a wedged centre whose neighbours are alike as far as the drawing tells (round a ring, decalin's and cyclobutane's centres) gets a hand
    // once one of them is singled out: each of that kind is singled out in turn, and the least key taken, the same whichever was drawn where;
    // again while some are still alike (a centrosymmetric ring), up to three deep. Kept within bounds (at most 12 of a kind, and 150 keys
    // in all, the same for every drawing of the molecule): past them, the key as it is, with each pair of such centres bonded to each
    // other told the same face or not (above), and the wedges as drawn only on centres with no such pair
    const first = solve([]);
    let tried = 0;
    const deepest = (marks: number[], r: { key: string; left: number[] | null }): string => {
      if (!r.left || marks.length >= 3 || r.left.length > 12) return r.key;
      tried += r.left.length;
      if (tried > 150) throw new RangeError('too many');
      return r.left.map((id) => deepest([...marks, id], solve([...marks, id]))).sort()[0];
    };
    let key = first.key;
    if (first.left && frag.length <= 400) { try { key = deepest([], first); } catch { key = first.key; } }
    out.push({ key, told, look: structureLook(c, frag, bonds, told), x: frag.reduce((s, x) => s + x.x, 0) / frag.length, y: frag.reduce((s, x) => s + x.y, 0) / frag.length });
  }
  return out;
}

/** How many bonds apart a structure's centers with abs, & or or are from each other (not looked at for more of them than a drawing has). */
function centersApart(atoms: Atom[], around: ReadonlyMap<number, Bond[]>): Map<number, Map<number, number>> {
  const out = new Map<number, Map<number, number>>(), marked = atoms.filter((a) => a.enhStereo);
  if (marked.length > 60) return out;
  for (const m of marked) {
    const far = new Map([[m.id, 0]]);
    // (a Map is gone through in the order it is filled, what is put in meanwhile too)
    for (const [id, n] of far) for (const b of around.get(id) ?? []) { const to = b.a1 === id ? b.a2 : b.a1; if (!far.has(to)) far.set(to, n + 1); }
    out.set(m.id, far);
  }
  return out;
}

/**
 * A structure's enhanced stereo (abs, and each AND or OR group) by what the centers of each are (`is`) and how far from
 * each other, not by the groups' numbers, which say only which centers go together.
 */
function stereoGroups(atoms: Atom[], is: ReadonlyMap<number, string>, apart: ReadonlyMap<number, Map<number, number>>): string {
  return enhancedCenters(atoms).map((g) => `|${g.type}:${g.atoms.map((a) => {
    const far = apart.get(a.id);
    return `${is.get(a.id)}${far ? `(${g.atoms.map((b) => (b === a ? '' : `${far.get(b.id)}${is.get(b.id)}`)).sort().join(',')})` : ''}`;
  }).sort().join(';')}`).sort().join('');
}

/** The AND and OR groups that centers of more than one structure are in, by the structures and centers in each: of the structures that `others`, the slide's on the other side, have as many of. */
function sharedGroups(c: Contents, keys: ReturnType<typeof structureKeys>, others: ReturnType<typeof structureKeys>): string {
  const more = new Map<string, number>();
  for (const k of keys) more.set(k.key, (more.get(k.key) ?? 0) + 1);
  for (const k of others) more.set(k.key, (more.get(k.key) ?? 0) - 1);
  const of = new Map<number, number>();
  keys.forEach((k, i) => { if (!more.get(k.key)) for (const id of k.told.keys()) of.set(id, i); });
  return enhancedCenters(c.atoms.filter((a) => of.has(a.id))).filter((g) => g.type !== 'abs' && new Set(g.atoms.map((a) => of.get(a.id))).size > 1)
    .map((g) => `${g.type}:${g.atoms.map((a) => { const k = keys[of.get(a.id)!]; return `${k.key} ${k.told.get(a.id)}`; }).sort().join(';')}`).sort().join('|');
}

/** A color as compared: black is a drawing's usual one, however it is said. */
const hue = (c: string | undefined): string | undefined => { const v = c?.trim().toLowerCase(); return !v || v === '#000' || v === '#000000' ? undefined : v; };

/**
 * How a structure is colored and highlighted: each atom's and bond's color and highlight and the fills of its
 * rings, by what the atoms are (`told`) and not by their numbers, so the same structure drawn in another order agrees.
 * Atoms that are alike but for their looks (a benzene ring's) are told apart by where those looks are round them, so two
 * highlights next to each other and two across the ring are different.
 */
function structureLook(c: Contents, atoms: Atom[], bonds: Bond[], told: Map<number, string>): string {
  const of = (x: Atom | Bond) => stable(x.highlight ? [hue(x.color), x.highlight.toLowerCase(), x.hl ?? {}] : hue(x.color) ? [hue(x.color)] : []);
  const out: string[] = [];
  const looks = new Map(atoms.map((a) => [a.id, of(a)])), bondLooks = new Map(bonds.map((b) => [b.id, of(b)]));
  const rings = c.shapes.filter((s) => s.ring?.length && told.has(s.ring[0]));
  if (!rings.length && ![...looks.values(), ...bondLooks.values()].some((l) => l !== '[]')) return '';
  const ringLook = (s: Shape): string => {
    const { color, fillColor, filled, fill, fill2, gradAngle, gradRadial, shadeSteps, pattern, patternColor, patternSize, transparency, shadow } = s;
    return rounded({ color: hue(color), fillColor: fillColor?.toLowerCase(), filled, fill, fill2, gradAngle, gradRadial, shadeSteps, pattern, patternColor, patternSize, transparency, shadow });
  };
  const ringsAt = new Map<number, string[]>();
  for (const s of rings) for (const id of s.ring!) ringsAt.set(id, [...(ringsAt.get(id) ?? []), ringLook(s)]);
  const around = new Map<number, { to: number; look: string }[]>();
  for (const b of bonds) for (const [from, to] of [[b.a1, b.a2], [b.a2, b.a1]]) around.set(from, [...(around.get(from) ?? []), { to, look: bondLooks.get(b.id)! }]);
  let is = new Map(atoms.map((a) => [a.id, hashOf(`${told.get(a.id)}${looks.get(a.id)}${(ringsAt.get(a.id) ?? []).sort().join('')}`)]));
  // (a very large structure's as far as 40 bonds away, which is quick)
  for (let kinds = 0, round = 0; round <= Math.min(atoms.length, atoms.length > 400 ? 40 : 400); round++) {
    const now = new Set(is.values()).size;
    if (now === kinds) break;
    kinds = now;
    const was = is;
    is = new Map(atoms.map((a) => [a.id, hashOf(`${was.get(a.id)}(${(around.get(a.id) ?? []).map((n) => `${n.look}${was.get(n.to)}`).sort().join(',')})`)]));
  }
  for (const a of atoms) { const l = looks.get(a.id)!; if (l !== '[]') out.push(`${is.get(a.id)}${l}`); }
  for (const b of bonds) { const l = bondLooks.get(b.id)!; if (l !== '[]') out.push(`${[is.get(b.a1), is.get(b.a2)].sort().join('-')}${l}`); }
  for (const s of rings) out.push(`ring ${s.ring!.map((id) => is.get(id)).sort().join('-')}${ringLook(s)}`);
  return out.sort().join(',');
}

/** stable(), with its numbers to a thousandth and what is not set (0, false or none) left out: a file keeps them no closer. */
function rounded(v: unknown): string {
  const near = (x: unknown): unknown => {
    if (typeof x === 'number') return +x.toFixed(3) || undefined;
    if (Array.isArray(x)) return x.map(near);
    if (x && typeof x === 'object') {
      const o = Object.entries(x).map(([k, y]) => [k, near(y)] as const).filter(([, y]) => y !== undefined);
      return o.length ? Object.fromEntries(o) : undefined;
    }
    return x === false || x === null ? undefined : x;
  };
  return stable(near(v)) ?? '';
}

/** A text box's margin above or below its text, where it isn't PowerPoint's usual one (0.05 inch). */
const ownMargin = (m: number): number | string | undefined => (Math.abs(m - 3.6) < 0.05 ? undefined : Math.abs(m) < 0.0005 ? 'none' : m);

/** How a text box is formatted: its characters' looks, its paragraphs' (bullets, levels, alignment, spacing), its line spacing, columns, direction and place in its box (top, middle or bottom). */
function textLook(c: Caption): string {
  // (runs next to each other that look alike are one, however the text is split)
  const runs: [number, string][] = [];
  for (const { text, ...r } of c.runs as TextRun[]) {
    if (!text) continue;
    // (bold or italic switched off in a title or text placeholder, whose master may have it on, is a look of its own)
    const off = c.ph ? `${r.bold === false ? ' not bold' : ''}${r.italic === false ? ' not italic' : ''}` : '';
    const look = rounded(r) + off, last = runs[runs.length - 1];
    if (last && last[1] === look) last[0] += text.length; else runs.push([text.length, look]);
  }
  // (each paragraph with the alignment it has, its own or the box's, and what it has besides that isn't the usual)
  const lines = c.runs.map((r) => r.text).join('').split('\n');
  const paras = lines.map((_t, k) => {
    const { align, ppx: _p, line, ...p }: ParaStyle = c.paras?.[k] ?? {};
    return rounded({ ...p, line: line === 1 ? undefined : line, align: align ?? c.justify });
  });
  return stable([runs, paras, rounded({ lineSpacing: c.lineSpacing === 1 ? undefined : c.lineSpacing, lineHeight: c.lineHeight, dir: c.dir, rot: c.rot, ...(c.inBox ? { anchor: c.inBox.anchor, top: ownMargin(c.inBox.t), bottom: ownMargin(c.inBox.b) } : {}), ...(c.cols && c.cols > 1 ? { cols: c.cols, colGap: c.colGap } : {}) })]);
}

/** Text for a value that does not depend on the order its fields were put in (so two decks that stored the same thing differently agree). */
export function stable(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0))) : x));
}

/** Arrows as compared: what kind each is and the way it points (alike to within 15 degrees), with where its middle is and how long it is. */
function arrowKeys(list: Arrow[]): { key: string; x: number; y: number; w: number; h: number; angle: number }[] {
  return list.map((r) => {
    // (numbers each deck gives its own things, and where things were last put, say nothing about the arrow itself; a curve's shape is in its own frame, so a moved arrow keeps it)
    const { id: _i, tail, head, from: _f, to: _t, stack: _s, grp: _g, grpPath: _p, grpName: _n, piece: _c, name: _m, step: _st, reagentFor: _rf, morph: _mo, ole: _o, ppt: _pp, pin: _pi, ...look } = r;
    return { key: stable(look), x: (tail.x + head.x) / 2, y: (tail.y + head.y) / 2, w: Math.hypot(head.x - tail.x, head.y - tail.y), h: 0, angle: Math.atan2(head.y - tail.y, head.x - tail.x) };
  });
}

/** Whether two arrows point the same way, to within 15 degrees (a difference, not a bucket: two close angles never fall either side of an edge). */
function sameWay(x: { angle: number }, y: { angle: number }): boolean {
  let d = Math.abs(x.angle - y.angle) % (2 * Math.PI);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return d <= Math.PI / 12;
}

/** A table's own line color, as compared, or undefined for the usual one: its style's, or black where it has no style. */
function tableLine(s: Shape): string | undefined {
  const own = s.color?.trim().toLowerCase();
  if (!own || !s.table || !slideTableStyle(s.table.style)) return hue(own);
  const line = own === '#000' ? '#000000' : own, usual = styleLineColor(s.table);
  // (a style that draws no lines shows no color for them)
  return !usual || line === usual.toLowerCase() ? undefined : line;
}

/** A video or sound as compared: its file and how it plays, with what is as usual left out (its length too: a file may not say it). */
function mediaKey(v: Media): string {
  const { src, length: _l, start, vol, ...plays } = v;
  // (one with no file, as a damaged drawing can have, is like any other such)
  return `${src ? keptHash(v, 'src', src) : ''}${rounded({ ...plays, start: start === 'click' ? start : undefined, vol: vol === undefined || vol >= 1 ? undefined : vol >= 0.0005 ? vol : 'none' })}`;
}

/** The things on a slide that are compared by what they are: pictures, videos and sounds (by their image), charts (by their data), other shapes. */
function shapeKey(s: Shape): string {
  if (s.chart) return `chart:${stable(s.chart.chart)}:${stable(s.chart.cells)}`;
  if (s.math) return `math:${s.math.tex}`;
  // (a video or sound by its file and how it plays, and by its picture)
  if (s.kind === 'picture' && s.video) return `${s.video.audio ? 'audio' : 'video'}:${s.src ? keptHash(s, 'src', s.src) : ''}:${mediaKey(s.video)}`;
  // (by all of its data: an edited picture can be as long as the one before and end as it did)
  if (s.kind === 'picture') return `picture:${s.src ? keptHash(s, 'src', s.src) : ''}`;
  // (with its line color: a style's lines are drawn in it)
  if (s.kind === 'table') { const line = tableLine(s); return `table:${stable(s.table)}${line ? `:${line}` : ''}`; }
  // (nor by the numbers each deck gives its own things: its group, its bracket's other half, its place in the order, what a frame is round)
  const { id: _i, x1: _a, y1: _b, x2: _c, y2: _d, z: _z, grp: _g, grpPath: _p, grpName: _n, bracketPair: _bp, piece: _pc, stack: _s, name: _m, pen: _pn, ole: _o, ppt: _pp, ...look } = s;
  return `shape:${stable({ ...look, ...(s.frame ? { frame: { padX: s.frame.padX, padY: s.frame.padY, fit: s.frame.fit } } : {}), ...(s.newman?.link ? { newman: { ...s.newman, link: true } } : {}), ...(s.smart?.marked ? { smart: { ...s.smart, marked: undefined } } : {}), ...(s.orb ? { orb: { ...s.orb, id: undefined } } : {}) })}`;
}

/** shapeKey, with how a picture is shown (its corrections and color, style, turn, flips, crop and link) and an equation's color. */
function lookKey(s: Shape): string {
  if (s.kind !== 'picture') return shapeKey(s);
  const { fx, look, rot, flipH, flipV, crop, link } = s;
  const shown = rounded({ fx, look, rot, flipH, flipV, crop, link, math: hue(s.math?.color) });
  return `${shapeKey(s)}${shown ? `:${shown}` : ''}`;
}

const shapeName = (key: string) => (key.startsWith('chart:') ? 'Chart' : key.startsWith('math:') ? 'Equation' : key.startsWith('picture:') ? 'Picture' : key.startsWith('video:') ? 'Video' : key.startsWith('audio:') ? 'Audio' : key.startsWith('table:') ? 'Table' : 'Shape');

/** Things of the two lists with the same key, paired: first those at the same place (the nearest in size), then the nearest to each other. */
function pairUp<T extends { key: string; x: number; y: number; w?: number; h?: number }>(a: T[], b: T[], alike: (x: T, y: T) => boolean): Map<T, T> {
  const there = new Map<string, T[]>();
  for (const y of b) { const l = there.get(y.key); if (l) l.push(y); else there.set(y.key, [y]); }
  const out = new Map<T, T>(), taken = new Set<T>();
  const away = (x: T, y: T) => Math.hypot(x.x - y.x, x.y - y.y);
  const size = (x: T, y: T) => Math.abs((x.w ?? 0) - (y.w ?? 0)) + Math.abs((x.h ?? 0) - (y.h ?? 0));
  const take = (x: T, y: T) => { out.set(x, y); taken.add(y); };
  for (const x of a) {
    let best: T | undefined;
    for (const y of there.get(x.key) ?? []) if (!taken.has(y) && away(x, y) <= 2 && alike(x, y) && (!best || size(x, y) < size(x, best))) best = y;
    if (best) take(x, best);
  }
  const rest = new Map<string, T[]>();
  for (const x of a) if (!out.has(x) && there.has(x.key)) { const l = rest.get(x.key); if (l) l.push(x); else rest.set(x.key, [x]); }
  for (const [key, xs] of rest) {
    const ys = there.get(key)!.filter((y) => !taken.has(y));
    // (hundreds alike and all moved: taken as they come, rather than every one measured against every other)
    if (xs.length * ys.length > 250_000) { for (const x of xs) { const y = ys.find((t) => !taken.has(t) && alike(x, t)); if (y) take(x, y); } continue; }
    const all = xs.flatMap((x) => ys.filter((y) => alike(x, y)).map((y) => ({ x, y, d: away(x, y) }))).sort((p, q) => p.d - q.d);
    for (const { x, y } of all) if (!out.has(x) && !taken.has(y)) take(x, y);
  }
  return out;
}

/**
 * How many of the things with the same key in both lists look different: each checked against the one at its
 * place in the other list, then those that moved against each other as they come, each once.
 */
function lookChanges(a: Looked[], b: Looked[]): number {
  let n = 0;
  const others = new Map<string, Looked[]>(), mine = new Map<string, Looked[]>();
  for (const [list, by] of [[a, mine], [b, others]] as const) for (const x of list) { const l = by.get(x.key); if (l) l.push(x); else by.set(x.key, [x]); }
  for (const [key, xs] of mine) {
    const ys = others.get(key) ?? [];
    if (movedTogether(xs, ys) || someMoved(xs, ys)) continue;
    // (several at one place: the one that looks the same first)
    const taken = new Set<Looked>();
    let moved: Looked[] = [];
    const here = (x: Looked) => ys.filter((y) => !taken.has(y) && Math.hypot(x.x - y.x, x.y - y.y) <= 2);
    const later: Looked[] = [];
    // (hundreds alike: taken as they come, rather than every one measured against every other)
    if (xs.length * ys.length > 250_000) moved = xs;
    else {
      for (const x of xs) { const y = here(x).find((t) => t.look === x.look); if (y) taken.add(y); else later.push(x); }
      for (const x of later) { const y = here(x)[0]; if (y) { taken.add(y); n++; } else moved.push(x); }
    }
    const left = ys.filter((y) => !taken.has(y)).map((y) => y.look);
    let unmatched = 0;
    for (const x of moved) {
      const k = left.indexOf(x.look);
      if (k >= 0) left.splice(k, 1); else unmatched++;
    }
    n += Math.min(unmatched, left.length);
  }
  return n;
}

interface Looked { key: string; look: string; x: number; y: number }

/** Whether these are the same things, looks and all, moved as one (so one of them can be where another was). */
function movedTogether(a: Looked[], b: Looked[]): boolean {
  if (!a.length || a.length !== b.length) return false;
  const inOrder = (l: Looked[]) => [...l].sort((p, q) => p.y - q.y || p.x - q.x);
  const xs = inOrder(a), ys = inOrder(b), dx = ys[0].x - xs[0].x, dy = ys[0].y - xs[0].y;
  return xs.every((x, k) => x.look === ys[k].look && Math.abs(ys[k].x - x.x - dx) <= 2 && Math.abs(ys[k].y - x.y - dy) <= 2);
}

/** Whether these are the same things, looks and all, some of them moved as one past the others, which stay where they are (so one can be where another was). */
function someMoved(a: Looked[], b: Looked[]): boolean {
  // (dozens alike: not tried for every way they may have moved)
  if (a.length < 2 || a.length > 40 || a.length !== b.length) return false;
  const near = (y: Looked, x: Looked, dx: number, dy: number) => y.look === x.look && Math.hypot(y.x - x.x - dx, y.y - x.y - dy) <= 2;
  const from = a.find((x) => !b.some((y) => near(y, x, 0, 0)));
  if (!from) return false;
  return b.some((to) => {
    const dx = to.x - from.x, dy = to.y - from.y;
    if (!near(to, from, dx, dy)) return false;
    // (the furthest along the way they moved first: the place it leaves is then free for the next)
    const left = new Set(b);
    return [...a].sort((p, q) => (q.x - p.x) * dx + (q.y - p.y) * dy).every((x) => {
      const y = [...left].find((t) => near(t, x, dx, dy)) ?? [...left].find((t) => near(t, x, 0, 0));
      return !!y && left.delete(y);
    });
  });
}

/**
 * Where a text box is on its slide, how wide, and how high where its height is its own (not its text's): its box's top, where its text sits in the middle or at the
 * bottom of the box, as its first line then moves with the number of lines.
 */
function textPlace(c: Caption): { x: number; y: number; w?: number; h?: number } {
  const down = c.inBox && c.boxH !== undefined ? c.inBox.dy : 0, turn = ((c.rot ?? 0) * Math.PI) / 180;
  return { x: c.x + down * Math.sin(turn), y: c.y - down * Math.cos(turn), ...(c.wrap ? { w: c.wrap } : {}), ...((c.ph || c.fit) && c.boxH !== undefined ? { h: c.boxH } : {}) };
}

/** Whether two are of another size: their widths, or their heights where both have one of their own. */
const otherSize = (x: { w?: number; h?: number }, y: { w?: number; h?: number }): boolean => Math.abs((x.w ?? 0) - (y.w ?? 0)) > 2 || (x.h !== undefined && y.h !== undefined && Math.abs(x.h - y.h) > 2);

/**
 * Take out what both lists have (by key), and say what is left: added, removed, or (paired in
 * order) changed; things in both that moved are counted. Of several alike, each is paired with the
 * one where it is, then with the nearest left, so one of them deleted doesn't make the rest moved.
 */
function diffLists<T extends { key: string; x: number; y: number; w?: number; h?: number }>(a: T[], b: T[], name: (t: T) => string, changed: (x: T, y: T) => string, worded?: (t: T, how: 'added' | 'removed') => string, alike: (x: T, y: T) => boolean = () => true): { lines: string[]; moved: number; resized: number } {
  const pairs = pairUp(a, b, alike);
  const taken = new Set(pairs.values());
  const gone = a.filter((x) => !pairs.has(x)), left = b.filter((y) => !taken.has(y));
  let moved = 0, resized = 0;
  for (const [x, y] of pairs) {
    if (Math.hypot(x.x - y.x, x.y - y.y) > 2) moved++;
    // a picture or shape made bigger or smaller (about its centre, or from a corner) is the same thing at the same place, but changed
    if (otherSize(x, y)) resized++;
  }
  const lines: string[] = [];
  const both = Math.min(gone.length, left.length);
  for (let k = 0; k < both; k++) lines.push(changed(gone[k], left[k]));
  // `worded` makes the whole line (so no wording is found again by pattern in the text itself)
  for (const x of gone.slice(both)) lines.push(worded ? worded(x, 'removed') : `${name(x)} removed`);
  for (const y of left.slice(both)) lines.push(worded ? worded(y, 'added') : `${name(y)} added`);
  return { lines, moved, resized };
}

/** What an animation's target is on its slide: the words, the look or the kind of thing, not the number it has there. */
function targetKey(t: AnimTarget, c: Contents): string {
  const para = t.para !== undefined ? `#${t.para}` : '';
  if (t.kind === 'caption') { const x = c.captions.find((k) => k.id === t.id); return `caption ${x ? plain(x) : '?'}${para}`; }
  if (t.kind === 'shape') { const x = c.shapes.find((k) => k.id === t.id); return `shape ${x ? (x.video ? `media ${x.src ? keptHash(x, 'src', x.src) : ''} ${x.video.src ? keptHash(x.video, 'src', x.video.src) : ''}` : shapeKey(x)) : '?'}`; }
  if (t.kind === 'arrow') { const x = c.arrows.find((k) => k.id === t.id); return `arrow ${x ? arrowKeys([x])[0].key : '?'}`; }
  if (t.kind === 'atom') {
    const x = c.atoms.find((k) => k.id === t.id);
    return `atom${t.bond ? ' bond' : ''} ${x ? `${x.z}${x.label ?? ''}` : '?'}`;
  }
  // (a structure's highlight or a canvas keyframe: counted from the first on the slide)
  return `${t.kind} ${t.id}`;
}

/** What differs between two versions of a slide, line by line (none when they are the same). */
export function slideDifferences(a: SlideView, b: SlideView): string[] {
  const out: string[] = [];
  const ta = slideTitle(a.contents), tb = slideTitle(b.contents);
  if (ta !== tb) out.push(ta && tb ? `Title changed: ${quote(ta)} → ${quote(tb)}` : tb ? `Title added: ${quote(tb)}` : `Title removed: ${quote(ta)}`);
  // (its look while it says the same, and where it is)
  const titleOf = (c: Contents) => c.captions.find((x) => x.ph === 'title' && plain(x));
  const ha = titleOf(a.contents), hb = titleOf(b.contents);
  if (ha && hb && ta === tb && textLook(ha) !== textLook(hb)) out.push('Title formatting changed');
  if (a.layout !== b.layout) out.push('Layout changed');
  // text (other than the title), and how it looks
  // (boxes in the order they stand, so two with the same words are paired by place, not by how they happen to be stored)
  const texts = (c: Contents) => c.captions.filter((x) => x.ph !== 'title' && plain(x)).map((x) => ({ key: plain(x), ...textPlace(x), look: textLook(x) })).sort((p, q) => p.y - q.y || p.x - q.x);
  const ca = texts(a.contents), cb = texts(b.contents);
  const t = diffLists(ca, cb, (x) => `Text ${quote(x.key)}`, (x, y) => `Text changed: ${quote(x.key)} → ${quote(y.key)}`, (x, how) => `Text ${how}: ${quote(x.key)}`);
  out.push(...t.lines);
  const restyled = lookChanges(ca, cb);
  if (restyled) out.push(`Text formatting changed (${restyled} text box${restyled > 1 ? 'es' : ''})`);
  // structures
  const sa = structureKeys(a.contents), sb = structureKeys(b.contents);
  const s = diffLists(sa, sb, () => 'Structure', () => 'Structure changed');
  out.push(...s.lines);
  // (one & or or group over two structures, or a group in each: said of the structures that are the same on both)
  if (sharedGroups(a.contents, sa, sb) !== sharedGroups(b.contents, sb, sa)) out.push('Stereo groups changed');
  const recolored = lookChanges(sa, sb);
  if (recolored) out.push(`Structure colors or highlights changed (${recolored} structure${recolored > 1 ? 's' : ''})`);
  // pictures, charts, tables, shapes
  const shapes = (c: Contents) => c.shapes.filter((x) => !x.ring && !x.pin).map((x) => ({ key: lookKey(x), x: (x.x1 + x.x2) / 2, y: (x.y1 + x.y2) / 2, w: Math.abs(x.x2 - x.x1), h: Math.abs(x.y2 - x.y1) }));
  const sh = diffLists(shapes(a.contents), shapes(b.contents), (x) => shapeName(x.key), (x, y) => (shapeName(x.key) === shapeName(y.key) ? `${shapeName(x.key)} changed` : `${shapeName(x.key)} replaced by ${/^[AE]/.test(shapeName(y.key)) ? 'an' : 'a'} ${shapeName(y.key).toLowerCase()}`));
  out.push(...sh.lines);
  // arrows: how many, then each one's kind and the way it points (a reversed or restyled arrow is a changed one)
  const na = a.contents.arrows.length, nb = b.contents.arrows.length;
  let arrowMoved = 0, arrowResized = 0;
  if (na !== nb) out.push(`Arrows: ${na} → ${nb}`);
  else {
    const ar = diffLists(arrowKeys(a.contents.arrows), arrowKeys(b.contents.arrows), () => 'Arrow', () => 'Arrow changed', undefined, sameWay);
    out.push(...ar.lines);
    arrowMoved = ar.moved; arrowResized = ar.resized;
  }
  const pa = ha && textPlace(ha), pb = hb && textPlace(hb);
  const moved = (pa && pb && Math.hypot(pa.x - pb.x, pa.y - pb.y) > 2 ? 1 : 0) + t.moved + s.moved + sh.moved + arrowMoved;
  if (moved) out.push(`Moved: ${moved} object${moved > 1 ? 's' : ''}`);
  const resized = (pa && pb && otherSize(pa, pb) ? 1 : 0) + t.resized + sh.resized + arrowResized;
  if (resized) out.push(`Resized: ${resized} object${resized > 1 ? 's' : ''}`);
  if (a.notes.trim() !== b.notes.trim()) out.push('Speaker notes changed');
  if (a.show && b.show) {
    // (no effect is none, but for its After time: After 0 seconds is a time of its own, as is any other)
    const trans = (x?: Transition) => JSON.stringify(!x ? null : x.kind !== 'none' ? x : x.advanceAfter !== undefined ? { advanceAfter: x.advanceAfter } : null);
    if (trans(a.show.transition) !== trans(b.show.transition)) out.push('Transition changed');
    // (the animations by what they do and to what: the things they act on are named by numbers each deck gives its own, so each is looked up on its slide)
    const effects = (x: Anim[] | undefined, c: Contents) => stable((x ?? []).map(({ target, trigger, ...r }) => ({ ...r, target: targetKey(target, c), trigger: trigger ? targetKey(trigger, c) : undefined })));
    if (effects(a.show.anims, a.contents) !== effects(b.show.anims, b.contents)) out.push('Animations changed');
    if (!!a.show.hidden !== !!b.show.hidden) out.push(b.show.hidden ? 'Slide hidden' : 'Slide no longer hidden');
    // (its own background, or none: the master's)
    if (stable(a.show.background ?? null) !== stable(b.show.background ?? null)) out.push('Background changed');
    if (!!a.show.hideGraphics !== !!b.show.hideGraphics) out.push(b.show.hideGraphics ? 'Background graphics hidden' : 'Background graphics shown');
    // (the slide's own header and footer: its number, footer and date shown or not, its footer text and date)
    if (stable(a.show.hf ?? null) !== stable(b.show.hf ?? null)) out.push('Header & Footer changed');
  }
  if (a.extra && b.extra) {
    const x = a.extra, y = b.extra;
    // (each comment by what it says and who said it, and where it is pinned, to the eighth of a point a PowerPoint
    // file keeps: not by the numbers each deck gives it, its replies and its people, nor by the order the two decks keep them in)
    const note = ({ pptAuthor: _p, ...n }: CommentNote) => ({ ...n, id: undefined });
    const notes = (l?: PinnedComment[]) => stable((l ?? []).map((c) => stable({ ...note(c), x: commentPlace(c.x), y: commentPlace(c.y), replies: c.replies?.length ? c.replies.map(note) : undefined })).sort());
    if (notes(x.comments) !== notes(y.comments)) out.push('Comments changed');
    // (each reference by its details, not its link to the item in Zotero's or another manager's library, and a References
    // slide by what it lists, not the bibliography Zotero last wrote for it: those follow what is compared, see below)
    const refs = (l?: unknown[]) => stable((l ?? []).map((r) => (r && typeof r === 'object' ? (({ live: _live, ...rest }: Record<string, unknown>) => rest)(r as Record<string, unknown>) : r)));
    const list = (l: unknown) => stable(l && typeof l === 'object' ? (({ zotero: _z, ...rest }: Record<string, unknown>) => rest)(l as Record<string, unknown>) : null);
    if (refs(x.refs) !== refs(y.refs) || list(x.refList) !== list(y.refList)) out.push('References changed');
    // (a look with nothing in it is none, as a copy of the slide has it)
    else if (stable(ownLook(x.refLook)) !== stable(ownLook(y.refLook))) out.push('Reference formatting changed');
    // (a canvas with no keyframes left is none, as a copy of the slide has it)
    const canvas = (c?: CanvasData) => (c?.keys.length ? c : null);
    // (its keyframes, or else its background and how it is shown)
    const cx = canvas(x.canvas), cy = canvas(y.canvas);
    if (stable(cx?.keys.map(keyAsSaved) ?? null) !== stable(cy?.keys.map(keyAsSaved) ?? null)) out.push('Canvas keyframes changed');
    else if (stable(cx && { ...cx, keys: null }) !== stable(cy && { ...cy, keys: null })) out.push('Canvas changed');
    // (the notes' bold, italic and underlined words, each character's look, when their words are the same: the same
    // look split into other runs, or plain runs and none, is no change; a look kept for other words is none)
    const look = (v: SlideView) => {
      const t = v.notes.trim(), from = v.notes.length - v.notes.trimStart().length;
      return stable(notesCharLooks(v.notes, v.extra?.notesLook).slice(from, from + t.length));
    };
    // (and what else PowerPoint gave the same words, a color, a size, a bullet, a link, which only its own copy of them holds)
    if (a.notes.trim() === b.notes.trim() && (look(a) !== look(b) || keptNotesLook(a) !== keptNotesLook(b))) out.push('Speaker notes formatting changed');
    if (!!x.ownItems !== !!y.ownItems) out.push(y.ownItems ? 'Layout items unlocked' : 'Layout items locked');
    // (not compared, as they follow what is: `zotero`, what Zotero last wrote for the references compared above (and so
    // the list's `zotero` and each reference's `live` link above), and the pictures and shapes on a notes page in `notesKept`)
  }
  return out;
}

/** What a run in PowerPoint's copy of the notes says that is no formatting (its language and spelling marks), or is kept beside the notes (notes-look.ts). */
const NOTES_RUN_SKIPS = new Set([...SKIP_ATTRS, 'kumimoji', 'b', 'i', 'u', 'strike']);
/** What a paragraph there says for its bullet, which the notes' text has. */
const NOTES_BULLET = new Set(['marL', 'indent']);
/** How deep a run's or paragraph's formatting there is read (a gradient's colors are five deep). */
const NOTES_DEEPEST = 32;

/**
 * The formatting of a slide's notes that only PowerPoint's own copy of them has (color, size, font,
 * links, alignment), as text to compare: '' for none, with no copy, or with one of other words or
 * looks than the notes now have (which is not saved back). Alike words are joined however PowerPoint
 * split them into runs, and a link goes by its address.
 */
function keptNotesLook(v: SlideView): string {
  const kept = v.extra?.notesKept;
  if (!kept?.xml || kept.text !== v.notes || (kept.look !== undefined && kept.look !== notesLookKey(v.notes, v.extra?.notesLook))) return '';
  const doc = parseNoDoctype(kept.xml);
  if (doc.getElementsByTagName('parsererror').length) return '';
  const inside = (el: Element | undefined, name?: string): Element[] => (el ? [...el.children].filter((e) => !name || e.localName === name) : []);
  const say = (el: Element, leave?: ReadonlySet<string>, skip: (k: Element) => boolean = () => false, deep = 0): string => {
    const attrs = [...el.attributes].filter((a) => !a.name.startsWith('xmlns') && !leave?.has(a.localName)).map((a) => {
      const rel = /^__REL_(\d+)__$/.exec(a.value), r = rel ? kept.rels[Number(rel[1])] : undefined;
      return `${a.localName}=${JSON.stringify(r ? r.target ?? r.data ?? '' : a.value)}`;
    }).sort();
    const held = deep >= NOTES_DEEPEST ? [] : inside(el).filter((k) => k.localName !== 'extLst' && !skip(k)).map((k) => `${k.localName}(${say(k, undefined, undefined, deep + 1)})`);
    return [...attrs, ...held].join(';');
  };
  let any = false;
  const paras = inside(doc.documentElement, 'p').map((p) => {
    const pPr = inside(p, 'pPr')[0], bullet = inside(pPr, 'buChar').length > 0;
    const para = pPr ? say(pPr, bullet ? NOTES_BULLET : undefined, (k) => bullet && k.localName.startsWith('bu')) : '';
    const runs: { look: string; n: number }[] = [];
    for (const r of inside(p)) {
      if (r.localName !== 'r' && r.localName !== 'fld' && r.localName !== 'br') continue;
      const rPr = inside(r, 'rPr')[0], is = rPr ? say(rPr, NOTES_RUN_SKIPS) : '';
      const n = r.localName === 'br' ? 1 : (inside(r, 't')[0]?.textContent ?? '').length, last = runs[runs.length - 1];
      if (last?.look === is) last.n += n; else runs.push({ look: is, n });
      if (is) any = true;
    }
    if (para) any = true;
    return [para, runs];
  });
  return any ? JSON.stringify(paras) : '';
}

/** A slide's own look for its reference lines, or null for none (an empty one is none). */
const ownLook = (l: unknown): unknown => (l && typeof l === 'object' && Object.keys(l).length ? l : null);

/** The changes from this deck (`mine`) to another version (`theirs`), in this deck's order. `matched`: their slides matched up already. */
export function compareDecks(mine: SlideView[], theirs: SlideView[], matched = matchSlides(mine, theirs)): SlideChange[] {
  const { pairs, onlyMine, onlyTheirs } = matched;
  const out: (SlideChange & { order: number })[] = [];
  // (a link to a slide is the same one when the two slides are: each version numbers its slides itself)
  const idHere = new Map(pairs.map(([i, j]) => [theirs[j].id, mine[i].id]));
  const relink = (link: string) => {
    const to = slideOfLink(link), here = to === null ? undefined : idHere.get(to);
    return to === null || !theirs.some((s) => s.id !== undefined) ? link : here !== undefined ? `#slide=${here}` : `${link} there`;
  };
  for (const [i, j] of pairs) {
    const details = slideDifferences(mine[i], { ...theirs[j], contents: relinkValues(theirs[j].contents, relink) as Contents });
    if (details.length) out.push({ kind: 'changed', mine: i, theirs: j, title: slideTitle(theirs[j].contents) || slideTitle(mine[i].contents), details, order: i });
  }
  for (const i of onlyMine) out.push({ kind: 'deleted', mine: i, title: slideTitle(mine[i].contents), details: ['Slide deleted in the other version'], order: i });
  for (const { theirs: j, after } of onlyTheirs) {
    const what = slideTitle(theirs[j].contents);
    out.push({ kind: 'inserted', theirs: j, after, title: what, details: [`Slide inserted${what ? '' : ' (no title)'}`], order: after + 0.5 + j / 1e4 });
  }
  return out.sort((a, b) => a.order - b.order).map(({ order: _o, ...c }) => c as SlideChange);
}
