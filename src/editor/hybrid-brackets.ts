// A drawn resonance hybrid's square brackets and the charge written outside them. They are ordinary
// shapes and text, so that a file shows them in any program, and say something of the atoms they are round:
// as each change finishes they go with those atoms (Doc.beforeCommit). A hybrid moved takes them along; one
// whose charge no longer is what they say is over, and is drawn as the structure its atoms and bonds
// are of; a copy without them has the charge on its atom.

import type { Atom, Bond, Caption, Doc, Entity, Shape } from '../model';
import { ionCharge } from '../chem/species';
import { dist } from '../geom';

type Before = ReadonlyMap<string, Entity | null>;
/** Brackets, the text outside them, the atoms between them, and those of them whose charges the text is for. */
interface Sign { shapes: [number, number]; caption: number; value: number; inside: number[]; own: number[] }
interface View { atoms: Atom[]; captions: Caption[]; shapes: Shape[] }

const plain = (c: Caption): string => c.runs.map((r) => r.text).join('').replace(/\s/g, '');
/** The charge a text is, its spaces taken out: +, −, 2−. Null for any other text. */
function chargeText(c: Caption): number | null {
  const m = /^(\d?)([+\-\u2212])$/.exec(plain(c));
  return m ? Number(m[1] || 1) * (m[2] === '+' ? 1 : -1) : null;
}
const now = (d: Doc): View => ({ atoms: [...d.atoms.values()], captions: [...d.captions.values()], shapes: [...d.shapes.values()] });
/** The drawing as it was before the change. */
function earlier(d: Doc, before: Before): View {
  const of = <T extends Entity>(k: string, m: ReadonlyMap<number, T>): T[] => [
    ...[...m.values()].filter((x) => !before.has(k + x.id)),
    ...[...before].filter(([key, was]) => key[0] === k && was).map(([, was]) => was as T),
  ];
  return { atoms: of('a', d.atoms), captions: of('c', d.captions), shapes: of('s', d.shapes) };
}
const net = (atoms: readonly Atom[], d: Doc): number => atoms.reduce((t, a) => t + ionCharge(a, d), 0);

/** The hybrids' brackets with their charges: two equal brackets facing each other, turned any way, with a charge by a corner. */
function signs(v: View, L: number): Sign[] {
  const texts = v.captions.filter((c) => chargeText(c) !== null);
  const halves = v.shapes.filter((s) => s.kind === 'bracket' && !s.repeat);
  if (!texts.length || halves.length < 2 || !v.atoms.some((a) => a.hybrid)) return [];
  const out: Sign[] = [], used = new Set<number>();
  for (const p of halves) {
    if (used.has(p.id)) continue;
    const ux = p.x2 - p.x1, uy = p.y2 - p.y1, h = Math.hypot(ux, uy), mid = (s: Shape) => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }), m = mid(p);
    if (!h) continue;
    // (its other half: as long, level with it, and drawn the other way)
    let q: Shape | null = null, wide = Infinity;
    for (const s of halves) {
      if (s.id === p.id || used.has(s.id)) continue;
      const n = mid(s), along = Math.abs((n.x - m.x) * ux + (n.y - m.y) * uy) / h, w = dist(m, n);
      if (Math.abs(s.x2 - s.x1 + ux) > 0.02 * h || Math.abs(s.y2 - s.y1 + uy) > 0.02 * h || along > 0.02 * h || w >= wide) continue;
      if (v.atoms.some((a) => a.hybrid && between(a, m, n, ux / h, uy / h, h))) { q = s; wide = w; }
    }
    if (!q) continue;
    const n = mid(q), inside = v.atoms.filter((a) => between(a, m, n, ux / h, uy / h, h)), own = inside.filter((a) => a.hybrid && a.charge);
    const corners = [p, q].flatMap((s) => [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }]);
    const far = (c: Caption) => Math.min(...corners.map((k) => dist(k, c)));
    const c = texts.reduce((a, b) => (far(b) < far(a) ? b : a));
    if (!own.length || far(c) > Math.max(2 * L, 0.6 * h)) continue;
    used.add(p.id).add(q.id);
    out.push({ shapes: [p.id, q.id], caption: c.id, value: chargeText(c)!, inside: inside.map((a) => a.id), own: own.map((a) => a.id) });
  }
  return out;
}
/** Is a point between two brackets with middles m and n, `h` long along (ux, uy)? */
function between(a: { x: number; y: number }, m: { x: number; y: number }, n: { x: number; y: number }, ux: number, uy: number, h: number): boolean {
  const wx = n.x - m.x, wy = n.y - m.y, across = ((a.x - m.x) * wx + (a.y - m.y) * wy) / (wx * wx + wy * wy || 1);
  return across > 0 && across < 1 && Math.abs((a.x - m.x) * ux + (a.y - m.y) * uy) < h / 2;
}

/** The δ• signs of radicals' hybrids, each with the atom it is by. */
function dots(v: View, L: number): { caption: Caption; atom: Atom }[] {
  const out: { caption: Caption; atom: Atom }[] = [];
  if (!v.atoms.some((a) => a.radical && a.hybrid === true)) return out;
  for (const c of v.captions) {
    if (plain(c) !== 'δ•') continue;
    let atom: Atom | null = null, near = 1.6 * L;
    for (const a of v.atoms) { const w = dist(a, c); if (w < near) { near = w; atom = a; } }
    if (atom) out.push({ caption: c, atom });
  }
  return out;
}

/** What goes with these atoms when they are copied: the brackets and charge of a hybrid wholly among them, and its δ•. */
export function hybridPartsOf(d: Doc, atoms: ReadonlySet<number>): { captions: number[]; shapes: number[] } {
  if (![...atoms].some((id) => d.atoms.get(id)?.hybrid)) return { captions: [], shapes: [] };
  const v = now(d), L = d.style.bondLength, whole = signs(v, L).filter((s) => s.inside.every((id) => atoms.has(id)));
  return {
    captions: [...whole.map((s) => s.caption), ...dots(v, L).filter((x) => [...d.fragmentOf(x.atom.id)].every((id) => atoms.has(id))).map((x) => x.caption.id)],
    shapes: whole.flatMap((s) => s.shapes),
  };
}

/** Show on these atoms what a hybrid shows for the whole ion. */
function showOn(d: Doc, ids: Iterable<number>): void {
  for (const id of ids) if (d.atoms.get(id)?.hybrid) d.updateAtom(id, { hybrid: undefined, hideCharge: undefined });
}

/**
 * Show on their atoms the charges and unpaired electrons of hybrids among these atoms that are not written
 * beside them: a copy of the atoms and bonds alone.
 */
export function showLostCharges(d: Doc, ids: Iterable<number>): void {
  const mine = new Set([...ids].filter((id) => d.atoms.get(id)?.hybrid));
  if (!mine.size) return;
  const L = d.style.bondLength, said = new Set(signs(now(d), L).flatMap((s) => s.own));
  const dotted = new Set(dots(now(d), L).map((x) => x.atom.id));
  const seen = new Set<number>();
  for (const id of mine) {
    if (seen.has(id)) continue;
    const all = [...d.fragmentOf(id)];
    for (const x of all) seen.add(x);
    const own = all.map((x) => d.atoms.get(x)!).filter((a) => a.hybrid && !said.has(a.id));
    // (a part that is neutral as a whole, a nitro group's, has no charge written)
    if (net(own, d)) showOn(d, own.filter((a) => a.charge).map((a) => a.id));
    // (the electron's δ• are by the atoms it moves over)
    const odd = own.filter((a) => a.radical && a.hybrid === true);
    if (odd.length && !all.some((x) => dotted.has(x))) showOn(d, odd.map((a) => a.id));
  }
}

/** The atoms joined to this one by a hybrid's bonds before the change. */
function linked(d: Doc, before: Before, id: number): Set<number> {
  const bonds = [...d.bonds.values()].filter((b) => !before.has('b' + b.id));
  for (const [k, was] of before) if (k[0] === 'b' && was) bonds.push(was as Bond);
  const next = new Map<number, number[]>();
  for (const b of bonds) if (b.hybrid) for (const [p, q] of [[b.a1, b.a2], [b.a2, b.a1]]) next.set(p, [...next.get(p) ?? [], q]);
  const out = new Set([id]);
  for (const x of out) for (const y of next.get(x) ?? []) out.add(y);
  return out;
}

/** Keep hybrids' brackets and charges in step with their atoms as a change finishes (`before`: how what it changed was). Call inside an edit. */
export function refitHybridBrackets(d: Doc, before: Before): void {
  let any = false;
  for (const [k, was] of before) if ((k[0] === 'a' && (was as Atom | null)?.hybrid) || (k[0] === 'a' && d.atoms.get(Number(k.slice(1)))?.hybrid) || k[0] === 'c') { any = true; break; }
  if (!any) return;
  const old = earlier(d, before), wasAt = new Map(old.atoms.map((a) => [a.id, a]));
  const gone = [...before].filter(([k, was]) => k[0] === 'b' && was && (was as Bond).hybrid && !d.bonds.has(was.id)).map(([, was]) => was as Bond);
  for (const s of signs(old, d.style.bondLength)) {
    // (one whose text was already something else, typed by hand, is the person's own)
    if (net(s.own.map((id) => wasAt.get(id)!), d) !== s.value) continue;
    if (!d.captions.has(s.caption)) { showOn(d, s.own); continue; }
    if (!s.inside.some((id) => before.has('a' + id)) && !gone.length) continue;
    const inside = new Set(s.inside), own = s.own.map((id) => d.atoms.get(id)).filter((a): a is Atom => !!a?.hybrid);
    if (net(own, d) !== s.value || gone.some((b) => inside.has(b.a1) && inside.has(b.a2))) {
      for (const b of [...d.bonds.values()]) if (b.hybrid && inside.has(b.a1) && inside.has(b.a2)) d.updateBond(b.id, { hybrid: undefined, dpos: 'auto' });
      showOn(d, s.inside);
      if (!before.has('c' + s.caption)) d.removeCaption(s.caption);
      for (const id of s.shapes) if (d.shapes.has(id) && !before.has('s' + id)) d.removeShape(id);
      continue;
    }
    // moved as a whole, its brackets left where they were
    if (before.has('c' + s.caption) || s.shapes.some((id) => before.has('s' + id))) continue;
    const by = s.inside.map((id) => { const a = d.atoms.get(id), w = wasAt.get(id)!; return a ? { x: a.x - w.x, y: a.y - w.y } : null; }), t = by[0];
    if (!t || (!t.x && !t.y) || by.some((v) => !v || Math.abs(v.x - t.x) > 1e-6 || Math.abs(v.y - t.y) > 1e-6)) continue;
    const c = d.captions.get(s.caption)!;
    d.updateCaption(c.id, { x: c.x + t.x, y: c.y + t.y });
    for (const id of s.shapes) { const b = d.shapes.get(id)!; d.updateShape(id, { x1: b.x1 + t.x, y1: b.y1 + t.y, x2: b.x2 + t.x, y2: b.y2 + t.y }); }
  }
  // a radical's δ• go with their atoms, and when its unpaired electron does
  const signsOf = dots(old, d.style.bondLength), over = new Set([...before].filter(([k, w]) => k[0] === 'a' && w && (w as Atom).radical && (w as Atom).hybrid === true && !d.atoms.get(w.id)?.radical).map(([, w]) => w!.id));
  if (signsOf.length) {
    const ended = new Set<number>();
    for (const id of over) for (const x of linked(d, before, id)) ended.add(x);
    for (const b of [...d.bonds.values()]) if (b.hybrid && ended.has(b.a1) && ended.has(b.a2)) d.updateBond(b.id, { hybrid: undefined, dpos: 'auto' });
    showOn(d, ended);
    for (const { caption, atom } of signsOf) {
      if (before.has('c' + caption.id)) continue;
      const a = d.atoms.get(atom.id);
      if (!a || ended.has(atom.id)) d.removeCaption(caption.id);
      else if (a.x !== atom.x || a.y !== atom.y) d.updateCaption(caption.id, { x: caption.x + a.x - atom.x, y: caption.y + a.y - atom.y });
    }
  }
  // a copy made without its brackets
  showLostCharges(d, [...before].filter(([k, was]) => k[0] === 'a' && !was).map(([k]) => Number(k.slice(1))));
}
