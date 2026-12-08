// Neutral ligands written in a formula or a label (PPh3, dppe, en, cod) give their metal a lone
// pair: the atom that gives it keeps the hydrogens it has as a free molecule. Used for text boxes
// read as chemistry (species.ts) and for drawn labels (the molfile, the label's tooltip, files).

import { hasImplicitH, implicitHydrogens, isMetal, lowestValence } from './elements';
import { groupFormula } from './group-formula';
import { L_LIGAND_NAMES, NICKNAMES, kekulize, parseSmiles, tokenize, type MiniGraph } from './labels';

/**
 * A formula's graph with each neutral ligand written in it (dppe, en, cod, PPh3) given to its
 * metal as a lone pair, not a shared bond, so the atom giving it has the H it has as a free
 * molecule; null when there is none. A ligand is told by its atoms off the metal making up the
 * molecule its name stands for, or by an atom whose bonds off the metal already leave it no H,
 * which the bond to the metal would give one by taking it to a higher valence (the P of PPh3,
 * P(OMe)3 or dppf, the S of SMe2).
 * `ext`: the bond orders the label makes to the structure, all at its first atom (a C(O)Fe
 * acyl's carbon has one, so it is not carbon monoxide).
 */
/** Elements whose atom at its lowest valence keeps a lone pair (groups 15 to 17). */
const LONE_PAIR = new Set([7, 8, 9, 15, 16, 17, 33, 34, 35, 51, 52, 53]);

export function givenPairs(g: MiniGraph, body: string, opts: { files?: boolean; ext?: number } = {}): MiniGraph | null {
  // (most labels have no metal: nothing to give, and no Kekulé pass to pay for)
  if (!g.atoms.some((a) => isMetal(a.z) && !a.dummy)) return null;
  const names = tokenize(body).filter((t) => t.kind === 'nick' && L_LIGAND_NAMES.has(t.text) && NICKNAMES[t.text]).map((t) => t.text);
  const free = new Set(names.map((n) => groupFormula(parseSmiles(NICKNAMES[n]), 0)));
  const starts = tokenStarts(g, body);
  const bonds = kekulize(g);
  const metal = (i: number) => isMetal(g.atoms[i].z);
  const other = (b: { a: number; b: number }, i: number) => (b.a === i ? b.b : b.a);
  // (the label's own bonds to the structure, on its first atom: off the metal)
  const outward = (i: number) => (i === 0 ? Math.max(0, opts.ext ?? 0) : 0);
  const d: MiniGraph = { atoms: g.atoms.map((a) => ({ ...a })), bonds: g.bonds.map((b) => ({ ...b })) };
  let changed = false;
  const given = new Set<number>();
  // carbon monoxide, Fe(CO)5: M←C⁻≡O⁺, as a lone CO label on a metal is to the engine (a file gets
  // the same, with a coordination bond, which any reader takes: M–C≡O with a neutral O is refused)
  const carbonyl = new Set<number>();
  g.atoms.forEach((a, i) => {
    if (a.z !== 6 || a.dummy || a.charge || a.hCount !== undefined) return;
    const mine = bonds.filter((b) => b.a === i || b.b === i);
    const off = mine.filter((b) => !metal(other(b, i)));
    if (outward(i) || off.length !== 1 || off[0].order !== 2 || off.length === mine.length) return;
    const o = other(off[0], i);
    if (g.atoms[o].z !== 8 || g.atoms[o].charge || bonds.some((b) => (b.a === o || b.b === o) && b !== off[0])) return;
    carbonyl.add(i);
    d.atoms[i].hCount = 0;
    d.atoms[i].charge = -1;
    d.atoms[o].charge = 1;
    for (const b of d.bonds) if ((b.a === i && b.b === o) || (b.a === o && b.b === i)) b.order = 3;
    given.add(i);
    changed = true;
  });
  g.atoms.forEach((a, i) => {
    if (carbonyl.has(i) || a.dummy || metal(i) || !hasImplicitH(a.z)) return;
    const mine = bonds.filter((b) => b.a === i || b.b === i);
    if (!mine.some((b) => metal(other(b, i)))) return;
    const own = mine.reduce((s, b) => s + (metal(other(b, i)) ? 0 : b.order), outward(i));
    const all = mine.reduce((s, b) => s + b.order, outward(i));
    // (NH3, H2O, PH3, H2S written with their hydrogens: whole molecules already, at the element's
    // lowest valence, so the bond to the metal is their lone pair; an NH2 amide's is not)
    if (a.hCount !== undefined) {
      // (only an atom with a lone pair to give: not the C of CH3Pt, CH4 or SiH4, nor B of BH3)
      if (a.hCount > 0 && LONE_PAIR.has(a.z) && own + a.hCount === lowestValence(a.z, a.charge)) { given.add(i); changed = true; }
      return;
    }
    if (implicitHydrogens(a.z, own, a.charge) === 0 && implicitHydrogens(a.z, all, a.charge) > 0) {
      d.atoms[i].hCount = 0;
      given.add(i);
      changed = true;
      return;
    }
    // (its atoms off the metal, as a molecule of their own, with this one's bonds to the metal left out)
    const part = [i];
    for (let k = 0; k < part.length; k++) {
      for (const b of bonds) {
        if (b.a !== part[k] && b.b !== part[k]) continue;
        const n = other(b, part[k]);
        if (!metal(n) && !part.includes(n)) part.push(n);
      }
    }
    const at = new Map(part.map((x, k) => [x, k]));
    const sub: MiniGraph = {
      atoms: part.map((x) => (x === i ? { ...g.atoms[x], hCount: implicitHydrogens(a.z, own, a.charge) } : { ...g.atoms[x] })),
      bonds: g.bonds.filter((b) => at.has(b.a) && at.has(b.b)).map((b) => ({ ...b, a: at.get(b.a)!, b: at.get(b.b)! })),
    };
    if (!free.has(groupFormula(sub, 0))) return;
    // (an abbreviation that is not an L ligand but reads as the same molecule once it gets an H is bonded
    // to the metal by a bond of its own: the mesityl of RuCl(Mes)(mes) is not the mesitylene beside it)
    const here = starts?.get(i);
    if (here && here.kind === 'nick' && !L_LIGAND_NAMES.has(here.text)) return;
    d.atoms[i].hCount = sub.atoms[0].hCount;
    given.add(i);
    changed = true;
  });
  // the lone pair's bond to the metal is dative, which has no valence of its own: the engine gets
  // none (as for a drawn dative bond; kept, it would give the en's N four bonds and the COD's
  // carbon five, which the engine refuses), and a file a coordination bond from the atom giving it
  // (BIOVIA CTfile Formats, V3000 bond type 9), as a drawn dative bond is written
  const dative = (b: { a: number; b: number }) => (given.has(b.a) && metal(b.b)) || (given.has(b.b) && metal(b.a));
  if (opts.files) {
    d.bonds = d.bonds.map((b) => (dative(b) ? { a: given.has(b.a) ? b.a : b.b, b: given.has(b.a) ? b.b : b.a, order: 9 } : b));
    // a chelating ligand (en, dppe, bpy, dme) gives its metal a lone pair from each end, where the
    // label joins it once: the file gets a coordination bond from its other donor atom too (no
    // hydrogens change: a lone pair given takes none); review of PR #1083
    const chelates = new Set(names.filter((n) => CHELATES.has(n)).map((n) => groupFormula(parseSmiles(NICKNAMES[n]), 0)));
    if (chelates.size) {
      for (const i of [...given]) {
        const m = bonds.map((b) => (b.a === i || b.b === i ? other(b, i) : -1)).find((n) => n >= 0 && metal(n));
        if (m === undefined) continue;
        const part = ligandPart(i);
        const at = new Map(part.map((x, k) => [x, k]));
        const sub: MiniGraph = { atoms: part.map((x) => ({ ...d.atoms[x] })), bonds: g.bonds.filter((b) => at.has(b.a) && at.has(b.b)).map((b) => ({ ...b, a: at.get(b.a)!, b: at.get(b.b)! })) };
        if (!chelates.has(groupFormula(sub, 0))) continue;
        // (the other atoms of its element that keep a lone pair: the en's second N, the dppe's second P)
        for (const j of part) {
          if (j === i || given.has(j) || g.atoms[j].z !== g.atoms[i].z || bonds.some((b) => (b.a === j || b.b === j) && metal(other(b, j)))) continue;
          d.bonds.push({ a: j, b: m, order: 9 });
          given.add(j);
        }
      }
    }
  } else d.bonds = d.bonds.filter((b) => !dative(b));
  return changed ? d : null;

  /** A ligand's atoms off the metal, from atom `i`. */
  function ligandPart(i: number): number[] {
    const part = [i];
    for (let k = 0; k < part.length; k++) {
      for (const b of bonds) {
        if (b.a !== part[k] && b.b !== part[k]) continue;
        const n = other(b, part[k]);
        if (!metal(n) && !part.includes(n)) part.push(n);
      }
    }
    return part;
  }
}

/**
 * Neutral ligands that give their metal two lone pairs, one from each end (Crabtree, The
 * Organometallic Chemistry of the Transition Metals: ethylenediamine, the bis(diphenylphosphino)-
 * alkanes, bipyridine, phenanthroline, TMEDA, DME). COD gives π-bonds, not atoms' lone pairs: left out.
 */
const CHELATES = new Set(['en', 'dppe', 'dppp', 'dppb', 'BINAP', 'bpy', 'bipy', 'phen', 'tmeda', 'TMEDA', 'dme', 'DME']);

/**
 * The written part (an element or an abbreviation) whose first atom each atom of a formula's graph is, when
 * the graph is the label read from left to right (every part's atoms one after another, a group
 * repeated as often as its count); null when the atoms don't add up to that.
 */
function tokenStarts(g: MiniGraph, body: string): Map<number, { text: string; kind: string }> | null {
  const stack: { text: string; kind: string; atoms: number }[][] = [[]];
  for (const t of tokenize(body)) {
    if (t.kind === 'other' && t.text === '(') { stack.push([]); continue; }
    if (t.kind === 'other' && t.text === ')') {
      const inner = stack.pop();
      if (!inner || !stack.length) return null;
      const times = t.explicit ? t.count : 1;
      for (let k = 0; k < times; k++) {
        if (stack[stack.length - 1].length + inner.length > g.atoms.length) return null;
        stack[stack.length - 1].push(...inner);
      }
      continue;
    }
    if (t.kind !== 'el' && t.kind !== 'nick') return null;
    const atoms = t.kind === 'el' ? (t.text === 'H' ? 0 : 1) : NICKNAMES[t.text] ? parseSmiles(NICKNAMES[t.text]).atoms.length : -1;
    if (atoms < 0) return null;
    for (let k = 0; k < Math.max(1, t.count); k++) {
      if (stack[stack.length - 1].length >= g.atoms.length) return null;
      stack[stack.length - 1].push({ text: t.text, kind: t.kind, atoms });
    }
  }
  const leaves = stack[0];
  if (stack.length !== 1 || leaves.reduce((n, x) => n + x.atoms, 0) !== g.atoms.length) return null;
  const out = new Map<number, { text: string; kind: string }>();
  let at = 0;
  for (const x of leaves) { if (x.atoms) out.set(at, { text: x.text, kind: x.kind }); at += x.atoms; }
  return out;
}
