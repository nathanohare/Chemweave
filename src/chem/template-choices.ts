// Tab's ways of putting a template down, without repeats. Two ways count as one when they draw
// the same atoms in the same places (a symmetric template turned or mirrored onto itself) or,
// when the template is joined to a structure, when they make the same molecule: a naphthalene
// fused onto a naphthalene four ways is one compound (2,3-benzo, so "anthracene"), not four.
// A way that adds nothing (every atom lands on an atom already there) is dropped too.
//
// The molecule is compared by its graph, as the drawing would have it after the template went
// down (atoms that land on atoms are shared, double bonds moved round as placeTemplate does):
// elements, charges, labels, bonds and their orders, refined round the graph until it settles
// (Weisfeiler-Lehman), which tells apart the structures a template can make. Kekulé forms of the
// same ring count as one: an atom's double bonds are counted, not where they go.

import type { Doc } from '../model';
import { type Template, type Placement, templatePoints, rematch, placedHDot, templateEnhStereo } from './templates';
import { atomAt, MERGE_FRACTION } from './chemgeom';
import { elementNumber } from './elements';

export interface ChoiceLike {
  pl: Placement;
  existing: Map<number, number>;
  bondFrom?: number;
  noMerge?: boolean;
}

/** The most bonds (counting a double bond as two) carbon, nitrogen and oxygen take, before a positive charge adds one. */
const MAX_VALENCE: Record<number, number> = { 6: 4, 7: 3, 8: 2 };

/** Structures bigger than this are compared by where the atoms go only (the graph sums would slow the pointer). */
const MAX_ATOMS = 600;

/** How a point (a multicenter atom) reads among moleculeSignature's nodes, as a drawn one's label does. */
const POINT = '0|0||0||m|';

/** A short, stable hash of a string (cyrb53). */
function hash(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Where the template's atoms would go: the drawn atom each lands on, or null for a new one. */
function landing(doc: Doc, t: Template, c: ChoiceLike, ok?: (atomId: number) => boolean): (number | null)[] {
  const pts = templatePoints(t, c.pl);
  const tol = c.pl.scale * MERGE_FRACTION;
  const used = new Set<number>(c.existing.values());
  return t.atoms.map((_, i) => {
    let id = c.existing.get(i);
    if (id === undefined && !c.noMerge) id = atomAt(doc, pts[i], tol, used, ok)?.id;
    if (id === undefined) return null;
    used.add(id);
    return id;
  });
}

/**
 * The template's bonds (by index) in an aromatic ring: a ring of up to eight atoms each with a
 * double or aromatic bond, as benzene's and naphthalene's Kekulé forms, or one the template circles.
 * Where the double bonds go round such a ring is one structure drawn another way.
 */
function aromaticBonds(t: Template): Set<number> {
  const n = t.atoms.length;
  const pi = new Array<boolean>(n).fill(false);
  const nbrs: [number, number][][] = t.atoms.map(() => []);
  t.bonds.forEach(([a, b, o], k) => {
    if (o === 2 || o === 1.5) pi[a] = pi[b] = true;
    nbrs[a].push([b, k]); nbrs[b].push([a, k]);
  });
  const out = new Set<number>();
  t.bonds.forEach(([a, b], k) => {
    if ((t.circle ?? []).some((r) => r.includes(a) && r.includes(b))) { out.add(k); return; }
    if (!pi[a] || !pi[b]) return;
    // the smallest ring through the bond, through atoms with a double or aromatic bond only
    const prev = new Map<number, number>([[a, -1]]);
    let front = [a];
    for (let depth = 1; depth < 8 && front.length && !prev.has(b); depth++) {
      const next: number[] = [];
      for (const x of front) for (const [y, bk] of nbrs[x]) {
        if (bk === k || prev.has(y) || !pi[y]) continue;
        prev.set(y, x);
        next.push(y);
      }
      front = next;
    }
    if (prev.has(b)) out.add(k);
  });
  return out;
}

/** The atoms' places and elements, in no particular order: the same for two ways that draw the same thing. */
export function drawnSignature(t: Template, pl: Placement): string {
  const pts = templatePoints(t, pl);
  const tol = Math.max(1e-6, pl.scale * 0.05);
  const at = pts.map((p) => `${Math.round(p.x / tol)},${Math.round(p.y / tol)}`);
  // (an AND or OR group by the places of its atoms, not its number, which placing renumbers: &1, &1,
  // &2 turned round is another drawing when it groups other centres together; read as placing reads
  // it, so a hand-edited settings file's odd value is no mark here either)
  const es = t.atoms.map((a) => templateEnhStereo(a[5]));
  // (each AND or OR group's places gathered once, not once for each of its atoms: a template with
  // many marked centres is read in time proportional to its atoms)
  const places = new Map<string, string[]>();
  es.forEach((e, k) => {
    if (!e || e.type === 'abs') return;
    const key = `${e.type}|${e.group ?? 1}`;
    const l = places.get(key);
    if (l) l.push(at[k]); else places.set(key, [at[k]]);
  });
  const groupText = new Map([...places].map(([key, l]) => [key, l.sort().join(';')]));
  const group = (i: number) => {
    const e = es[i];
    if (!e || e.type === 'abs') return e?.type ?? '';
    return `${e.type}[${groupText.get(`${e.type}|${e.group ?? 1}`)}]`;
  };
  const atoms = pts.map((_, i) => `${at[i]},${t.atoms[i][2]},${t.atoms[i][3] ?? 0},${t.atoms[i][4] ?? ''},${t.atoms[i][5]?.iso ?? ''},${t.atoms[i][5]?.rad ?? ''},${placedHDot(t.atoms[i][5], pl.mirror) ?? ''},${group(i)},${t.atoms[i][4] ? grpOf(t.atoms[i][5]) : ''}`).sort().join(' ');
  // (the bonds too: the same atoms joined another way, a wedge turned round, or a C=C moved round a
  // cyclohexene or cyclopentadiene, are another drawing)
  const kekule = aromaticBonds(t);
  const bonds = t.bonds.map(([a, b, o, disp], k) => {
    const flat = !disp || disp === 'solid' || disp === 'wavy' || disp === 'dash' || disp === 'hash' || disp === 'bold' || disp === 'hydrogen' || disp === 'ionic';
    const ends = flat ? [at[a], at[b]].sort() : [at[a], at[b]];
    // (not the order of a bond in an aromatic ring: a Kekulé form moved round it is the same drawing)
    return `${ends.join('>')}:${disp ?? ''}:${kekule.has(k) ? '' : o}`;
  }).sort().join(' ');
  // (and which atoms a variable attachment or a hapto bond is on)
  const on = [...(t.variable ?? []).map(([a, l]) => `v${at[a]}:${l.map((i) => at[i]).sort().join(';')}`), ...(t.hapto ?? []).map(([a, l]) => `h${at[a]}:${l.map((i) => at[i]).sort().join(';')}`)].sort().join(' ');
  return `${atoms}|${bonds}|${on}`;
}

/**
 * The molecule the drawing would hold round the template once it is put down this way (the
 * structures it touches, and the template), as a hash; null when that can't be told cheaply.
 * '' when the template would add nothing.
 */
/** A saved template atom's contracted-label group as text, '' when it is missing or not a string (a hand-edited settings file; placing reads it the same way, moreOf). */
const grpOf = (more: { grp?: unknown } | undefined): string => (typeof more?.grp === 'string' ? more.grp : '');

export function moleculeSignature(doc: Doc, t: Template, c: ChoiceLike, ok?: (atomId: number) => boolean): string | null {
  const land = landing(doc, t, c, ok);
  const ids: (number | string)[] = land.map((id, i) => id ?? `n${i}`);
  // the drawn structures the template touches
  const seeds = land.filter((id): id is number => id !== null);
  if (c.bondFrom !== undefined) seeds.push(c.bondFrom);
  const drawn = new Set<number>();
  const stack = [...seeds];
  // (the points tied to each drawn atom: a group on any atom of a ring is met from the ring too)
  const pointsOn = new Map<number, number[]>();
  for (const a of doc.atoms.values()) for (const x of a.multi ?? []) { const l = pointsOn.get(x); if (l) l.push(a.id); else pointsOn.set(x, [a.id]); }
  while (stack.length) {
    const id = stack.pop()!;
    if (drawn.has(id) || !doc.atoms.has(id)) continue;
    drawn.add(id);
    if (drawn.size > MAX_ATOMS) return null;
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid);
      if (b) stack.push(b.a1 === id ? b.a2 : b.a1);
    }
    for (const x of pointsOn.get(id) ?? []) stack.push(x);
    for (const x of doc.atoms.get(id)!.multi ?? []) stack.push(x);
  }
  // nodes and their own labels
  const label = new Map<number | string, string>();
  for (const id of drawn) {
    const a = doc.atoms.get(id)!;
    label.set(id, `${a.z}|${a.charge}|${a.label ?? ''}|${a.isotope}|${a.radical ?? ''}|${a.multi ? 'm' : ''}|${a.label ? a.group ?? '' : ''}`);
  }
  // (a saved template's atom keeps its isotope, radical and a contracted label's group: a ¹³C makes another molecule)
  t.atoms.forEach(([, , el, charge, lab, more], i) => { if (land[i] === null) label.set(`n${i}`, `${elementNumber(el) ?? 6}|${charge ?? 0}|${lab ?? ''}|${more?.iso ?? 0}|${more?.rad ?? ''}||${lab ? grpOf(more) : ''}`); });
  const key = (a: number | string, b: number | string) => (String(a) < String(b) ? `${a}~${b}` : `${b}~${a}`);
  const edges = new Map<string, [number | string, number | string, number]>();
  for (const id of drawn) {
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid);
      if (b && drawn.has(b.a1) && drawn.has(b.a2)) edges.set(key(b.a1, b.a2), [b.a1, b.a2, b.order]);
    }
  }
  // the template's bonds, double bonds moved as placeTemplate moves them next to drawn ones
  const hasDouble = (id: number) => (doc.adj.get(id) ?? []).some((bid) => (doc.bonds.get(bid)?.order ?? 0) >= 2);
  const satisfied = (i: number) => land[i] !== null && hasDouble(land[i]!);
  const doubles = t.atoms.some((_, i) => satisfied(i)) ? rematch(t, satisfied) : null;
  let added = land.some((id) => id === null);
  t.bonds.forEach(([i, j, order, display], k) => {
    const a = ids[i], b = ids[j];
    if (a === b || edges.has(key(a, b))) return;
    let o = order;
    if (doubles && (o === 1 || o === 2) && !display) o = doubles.has(k) ? 2 : 1;
    else if (o === 2 && (satisfied(i) || satisfied(j))) o = 1;
    edges.set(key(a, b), [a, b, o]);
    added = true;
  });
  if (c.bondFrom !== undefined && !edges.has(key(c.bondFrom, ids[t.attach]))) {
    edges.set(key(c.bondFrom, ids[t.attach]), [c.bondFrom, ids[t.attach], 1]);
    added = true;
  }
  // A group on any of some ring atoms (a variable attachment) and a metal on a ring (a hapto bond)
  // hang from a point tied to those atoms. The point is a node, joined to its atoms by links of
  // their own kind, so two ways round that leave other atoms open to the group are two molecules.
  // The links count in no atom's valence and close no ring.
  const links: [number | string, number | string, string][] = [];
  const drawnPoint = (id: number) => { const p = doc.atoms.get(id)!; for (const x of p.multi ?? []) if (drawn.has(x)) links.push([id, x, p.variable ? 'v' : 'h']); };
  for (const id of drawn) if (doc.atoms.get(id)!.multi) drawnPoint(id);
  // (a point laid over a drawn one, on the same atoms of the same atom, is that point, nothing new)
  const alreadyDrawn = (from: number, members: number[]): boolean => {
    const at = ids[from], on = new Set(members.map((i) => ids[i]));
    return typeof at === 'number' && doc.neighbors(at).some(({ multi }) => !!multi && multi.length === on.size && multi.every((x) => on.has(x)));
  };
  const point = (id: string, from: number, members: number[], order: number, kind: string) => {
    if (alreadyDrawn(from, members)) return;
    if (!label.has(id)) {
      label.set(id, POINT);
      for (const i of members) links.push([id, ids[i], kind]);
    }
    edges.set(key(ids[from], id), [ids[from], id, order]);
    added = true;
  };
  (t.hapto ?? []).forEach(([m, members], k) => point(`h${k}`, m, members, 1, 'h'));
  (t.variable ?? []).forEach(([from, members, , , shared, order], k) => point(shared === undefined || shared === null ? `v${k}` : `s${shared}`, from, members, order ?? 1, 'v'));
  if (!added) return '';
  // an atom given more bonds than it can have (the template laid over the structure): a way to skip
  const valence = new Map<number | string, number>();
  for (const [a, b, o] of edges.values()) { valence.set(a, (valence.get(a) ?? 0) + o); valence.set(b, (valence.get(b) ?? 0) + o); }
  let over = false;
  for (const [id, l] of label) {
    const [z, charge, lab] = l.split('|');
    const max = lab ? undefined : MAX_VALENCE[Number(z)];
    if (max !== undefined && (valence.get(id) ?? 0) > max + Math.max(0, Number(charge) || 0) + 0.01) over = true;
  }
  // Kekulé forms alike: an atom's double bonds counted, single and double bonds alike otherwise
  const nbrs = new Map<number | string, [number | string, string][]>();
  const doublesAt = new Map<number | string, number>();
  for (const id of label.keys()) nbrs.set(id, []);
  for (const [a, b, o] of edges.values()) {
    const kind = o === 1 || o === 2 || o === 1.5 ? 's' : String(o);
    nbrs.get(a)?.push([b, kind]);
    nbrs.get(b)?.push([a, kind]);
    if (o === 2) { doublesAt.set(a, (doublesAt.get(a) ?? 0) + 1); doublesAt.set(b, (doublesAt.get(b) ?? 0) + 1); }
    if (o === 1.5) { doublesAt.set(a, (doublesAt.get(a) ?? 0) + 0.5); doublesAt.set(b, (doublesAt.get(b) ?? 0) + 0.5); }
  }
  // The smallest ring through each bond (0 for none): neighbour hashing alone can't tell rings of
  // one size from another, so decalin and bicyclopentyl, or spiro and fused rings, would look alike.
  const ringOf = new Map<string, number>();
  // (rings of up to 12 atoms are told apart, so each search stops there and a big structure stays quick)
  for (const [ka, [a, b]] of edges) {
    const dist = new Map<number | string, number>([[a, 0]]);
    const queue: (number | string)[] = [a];
    if ((nbrs.get(a)?.length ?? 0) < 2 || (nbrs.get(b)?.length ?? 0) < 2) { ringOf.set(ka, 0); continue; }
    for (let q = 0; q < queue.length && !dist.has(b); q++) {
      const x = queue[q];
      if (dist.get(x)! >= 11) break;
      for (const [y] of nbrs.get(x) ?? []) {
        if (dist.has(y) || (x === a && y === b)) continue;
        dist.set(y, dist.get(x)! + 1);
        queue.push(y);
      }
    }
    ringOf.set(ka, dist.has(b) ? dist.get(b)! + 1 : 0);
  }
  const ringsAt = new Map<number | string, number[]>();
  for (const [ka, [a, b]] of edges) for (const x of [a, b]) { const r = ringsAt.get(x) ?? []; r.push(ringOf.get(ka)!); ringsAt.set(x, r); }
  for (const [a, b, kind] of links) { nbrs.get(a)?.push([b, kind]); nbrs.get(b)?.push([a, kind]); }
  let cur = new Map<number | string, string>();
  for (const [id, l] of label) cur.set(id, hash(`${l}|${Math.round(doublesAt.get(id) ?? 0)}|${(ringsAt.get(id) ?? []).sort((x, y) => x - y).join('.')}`));
  let classes = new Set(cur.values()).size;
  for (let round = 0; round < label.size; round++) {
    const next = new Map<number | string, string>();
    for (const [id, l] of cur) next.set(id, hash(l + '(' + nbrs.get(id)!.map(([n, k]) => `${k}${cur.get(n)}`).sort().join(',') + ')'));
    cur = next;
    const n = new Set(cur.values()).size;
    if (n === classes) break;
    classes = n;
  }
  return (over ? '!' : '') + hash(`${label.size}/${edges.size}/` + [...cur.values()].sort().join(','));
}

/**
 * The ways to offer, best first, with repeats left out (see above). `chemistry`: compare the
 * molecules made, as well as the drawing (for a template joined to a structure; a template put
 * down on its own is turned and mirrored for the look, so only drawings that match are repeats).
 */
export function distinctChoices<C extends ChoiceLike>(doc: Doc, t: Template, choices: C[], chemistry: boolean, ok?: (atomId: number) => boolean): C[] {
  if (choices.length < 2) return choices;
  // wedges and depths: the molecule's graph can't tell the ways apart, so compare drawings only
  const stereo = !!t.z || t.bonds.some(([, , , d]) => d && d !== 'solid' && d !== 'bold') || t.atoms.some((a) => a[5]?.hd || templateEnhStereo(a[5]));
  const sigs = choices.map((c) => {
    const m = chemistry && !stereo ? moleculeSignature(doc, t, c, ok) : null;
    return m === null ? `d:${drawnSignature(t, c.pl)}` : m === '' ? '' : `m:${m}`;
  });
  // ways that add nothing, or overload an atom, are left out while there are better ones
  const good = sigs.some((g) => g && !g.startsWith('m:!'));
  const out: C[] = [];
  const seen = new Set<string>();
  choices.forEach((c, i) => {
    const g = sigs[i];
    if (!g || (good && g.startsWith('m:!')) || seen.has(g)) return;
    seen.add(g);
    out.push(c);
  });
  return out.length ? out : choices.slice(0, 1);
}
