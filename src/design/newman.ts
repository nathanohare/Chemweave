// Newman and sawhorse projections (Chemistry ▸ Newman Projection…): the groups on the two ends
// of a bond as worked out by chem/newman.ts, drawn as an ordinary circle, lines and text inside
// an invisible frame that keeps the numbers and which structure and bond it shows, so the
// projection is drawn again when that structure changes, and double-clicking it opens the window
// again (as energy diagrams do). In CDXML and Office files it is a circle, lines and text, and the
// frame's numbers travel with it.

import { Doc, outsideValence, type Arrow, type Atom, type Caption, type Frame, type Shape } from '../model';
import { crosses, type Vec } from '../geom';
import type { Measure } from '../editor/arrange';
import { chemRuns } from '../text/chemtext';
import { frameBox, frameMembers, keepHideLock } from '../editor/frames';
import { labelGraph, labelSpec, layoutLabel, massHead, sameGroupGraph, tokenize, type MiniGraph, type Token } from '../chem/labels';
import { repeatCount, repeatGroups } from '../chem/polymer';
import { haworthFaces } from '../chem/haworth';
import { idealGroups, sizeRanks, type NewmanGroup } from '../chem/newman';
import { elementNumber, GROUP_LIKE, implicitHydrogens, SYMBOLS } from '../chem/elements';
import { writeMark } from '../chem/label-marks';
import { possibleStereocentres, stereoSize, stereoText, stereoAnchor, stereoSense } from '../chem/stereo';
import { stereoLook } from '../chem/stereo-look';
import { doubleBondGap } from '../style';
import { OLD_RING_ARC, type EyeStyle, type NewmanLook } from './newman-prefs';
import { frameRedrawn } from './frame-redrawn';
import { keepLabels, readLabels } from './frame-labels';

export { DEFAULT_NEWMAN_PREFS, NEWMAN_LOOK, OLD_RING_ARC, parseNewmanPrefs, type EyeStyle, type NewmanLook, type NewmanPrefs, type NewmanText, type RankLook, type RingArcLook } from './newman-prefs';

/** What a projection keeps: the view it shows and where it came from. */
export interface NewmanData {
  kind: 'newman' | 'sawhorse';
  front: NewmanGroup[];
  back: NewmanGroup[];
  /** Degrees the back atom is turned from the conformer (the dial). */
  turn: number;
  /**
   * The drawn structure it shows and the bond, front atom first (drawn atom ids), while linked:
   * `key` is the structure as it was (atoms, labels, bonds, wedges and which way round its
   * stereocenters are), so a change to it redraws the projection. In a file, ids change: `at` keeps
   * where the bond's two atoms were drawn, and they are found again there on opening.
   */
  link?: { atoms: number[]; front: number; back: number; key: string; at?: [number, number, number, number] };
  /** The viewing mark (eye and dotted arrow) drawn on the structure, while there is one. */
  mark?: { arrows: number[]; shapes: number[]; color: string; at: [number, number, number, number]; eye?: EyeStyle };
  /** Which conformer (0 = the most stable), its energy above the lowest (kcal/mol) and how it was worked out. */
  conformer: number;
  energy?: number;
  method?: string;
  /** Where the conformation came from: the most stable, as drawn, or a turned angle. */
  source: 'stable' | 'drawn' | 'angle';
  look: NewmanLook;
  /**
   * The front and back atoms' elements, charges and isotopes, as on the structure (a sawhorse
   * draws its two atoms as these). Not set (older files): both are carbon.
   */
  centres?: [NewmanCentre, NewmanCentre];
}

/** One of the two atoms a projection looks down the bond between. */
export interface NewmanCentre { z: number; charge?: number; isotope?: number; radical?: 'singlet' | 'doublet' | 'triplet'; rs?: 'R' | 'S' }

/**
 * The front and back atoms of a projection (molfile atoms f and b of the structure's export,
 * `mol` that molfile as read back, `map` its atoms' drawn ids) as the 3-D model has them: the
 * element, charge and isotope from the molfile, so a bond to a label uses its expanded atom.
 * The drawn atom gives the radical, and the charge and isotope when there is no molfile.
 * Undefined when either atom can't be found.
 */
export function newmanCentres(
  doc: Doc,
  mol: { atoms: { sym: string; charge?: number; iso?: number }[] } | null,
  map: number[],
  f: number,
  b: number,
  rsOf?: (molIdx: number, atomId: number | undefined) => string | null | undefined,
): [NewmanCentre, NewmanCentre] | undefined {
  const one = (i: number): NewmanCentre | undefined => {
    const id = map[i];
    const a = id !== undefined && id >= 0 ? doc.atoms.get(id) : undefined;
    const m = mol?.atoms[i];
    const z = (m && elementNumber(m.sym)) ?? a?.z;
    if (z === undefined) return undefined;
    // (a label's charge is on its atoms in the molfile; the drawn atom's when the molfile has none)
    const charge = m ? m.charge ?? 0 : a?.charge ?? 0;
    // (the molfile's when there is one: a label's drawn atom can carry an isotope its expanded atom hasn't)
    const isotope = m ? m.iso : a?.isotope;
    const rawRs = rsOf?.(i, id !== undefined && id >= 0 ? id : undefined);
    const rs = rawRs === 'R' || rawRs === 'S' ? rawRs : undefined;
    return { z, ...(charge ? { charge } : {}), ...(isotope ? { isotope } : {}), ...(a?.radical ? { radical: a.radical } : {}), ...(rs ? { rs } : {}) };
  };
  const cf = one(f), cb = one(b);
  return cf && cb ? [cf, cb] : undefined;
}

/** A centre as saved, with anything a file got wrong left out (an unknown element is carbon). */
function cleanCentre(k: NewmanCentre | undefined): NewmanCentre {
  const z = k && Number.isInteger(k.z) && k.z > 1 && SYMBOLS[k.z] ? k.z : 6;
  const charge = k && Number.isInteger(k.charge) && Math.abs(k.charge!) <= 8 ? k.charge! : 0;
  const isotope = k && Number.isInteger(k.isotope) && k.isotope! > 0 && k.isotope! < 400 ? k.isotope! : 0;
  const radical = k && (k.radical === 'singlet' || k.radical === 'doublet' || k.radical === 'triplet') ? k.radical : undefined;
  const rs = k && (k.rs === 'R' || k.rs === 'S') ? k.rs : undefined;
  return { z, ...(charge ? { charge } : {}), ...(isotope ? { isotope } : {}), ...(radical ? { radical } : {}), ...(rs ? { rs } : {}) };
}

export interface NewmanParts { captions: number[]; arrows: number[]; shapes: number[]; atoms?: number[]; /** How much smaller than asked the labels were written to fit (1: full size). */ scale?: number }

const RAD = Math.PI / 180;
/** Unit vector at `deg` clockwise from up, on the page (y down). */
const dir = (deg: number): Vec => ({ x: Math.sin(deg * RAD), y: -Math.cos(deg * RAD) });

const MASS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const isMass = (t: Token | undefined): boolean => t?.kind === 'other' && MASS.includes(t.text);
const isBondSign = (t: Token): boolean => t.kind === 'other' && (t.text === '=' || t.text === '≡');
/** Does a label say an isotope: D, T, a mass number raised before a symbol (¹³CH3), or the R* of a labeled group too long to write? */
const saysIsotope = (toks: Token[]): boolean => toks.some((t, i) => (t.text === '*' && toks[i - 1]?.text === 'R') || (t.kind === 'el' && (t.text === 'D' || t.text === 'T')) || (isMass(t) && toks[i + 1]?.kind === 'el'));

/**
 * The pieces of a label with isotopes in it, last first: a mass number stays before its own atom, a
 * bracketed group is turned round inside its brackets, and an R's * and a charge stay after theirs
 * (¹³CH3 → H3¹³C, C(CD3)3 → (D3C)3C, CD=CH2 → H2C=DC). Null when it has other punctuation in it.
 */
function reversedTokens(toks: Token[]): string | null {
  const out: string[] = [];
  const count = (t: Token) => (t.count > 1 || t.explicit ? String(t.count) : '');
  // (with a double or triple bond in it a charge written last stays on its atom: CD=NH2+ → H2N+=DC)
  const last = toks[toks.length - 1];
  const own = toks.some(isBondSign) ? last?.charge : '';
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.kind !== 'other') { out.push(t.text + count(t)); continue; }
    if (isMass(t)) {
      let j = i, digits = '';
      while (isMass(toks[j])) digits += toks[j++].text;
      if (toks[j]?.kind === 'el') { out.push(digits + toks[j].text + count(toks[j])); i = j; continue; }
      // (the digits of a charge, N²+, stay with its atom)
      if (!toks[j] || !sign(out, digits)) return null;
      i = j - 1;
    } else if (t.text === '(') {
      let j = i + 1;
      for (let depth = 1; j < toks.length; j++) { if (toks[j].kind !== 'other') continue; if (toks[j].text === '(') depth++; else if (toks[j].text === ')' && --depth === 0) break; }
      const inner = j < toks.length ? reversedTokens(toks.slice(i + 1, j)) : null;
      if (inner === null) return null;
      out.push('(' + inner + ')' + count(toks[j]));
      i = j;
    } else if (isBondSign(t)) out.push(t.text);
    else if (t.text === '*' && out.length) out[out.length - 1] += t.text;
    else if (!sign(out, t.text)) return null;
  }
  if (own && !sign(out, own)) return null;
  return out.reverse().join('');
}

/** Puts a charge with the last atom written (not one of its hydrogens): ND2+CH3 → H3CD2N+. False when there is none. */
function sign(out: string[], charge: string): boolean {
  let k = out.length - 1;
  while (k > 0 && /^[HDT]\d*$/.test(out[k])) k--;
  if (k < 0) return false;
  out[k] += charge;
  return true;
}

/** The label written the other way round, for a group on the left (CH3 → H3C, CO2Me → MeO2C). `isotopes`: it is one with isotopes in it, whatever its text says (its mass number kept apart). */
export function reversedLabel(label: string, isotopes = false): string {
  const toks = tokenize(label);
  if (toks.length < 2) return label;
  // the charge stays at the end, after the whole group (CO2− → O2C−, not O2−C), as ChemDraw writes it
  const charge = toks[toks.length - 1].charge;
  if (isotopes || saysIsotope(toks)) { const back = reversedTokens(toks); return back === null ? label : back + (toks.some(isBondSign) ? '' : charge); }
  // (a double or triple bond and brackets are turned round as well: C≡CH → HC≡C, B(OH)2 → (HO)2B)
  if (toks.some((t) => t.kind === 'other')) {
    const back = toks.every((t) => t.kind !== 'other' || isBondSign(t) || t.text === '(' || t.text === ')') ? reversedTokens(toks) : null;
    const text = back === null ? label : back + (toks.some(isBondSign) ? '' : charge);
    // (one whose charge would come after a count or a bracket, (CH2)2NH3+ or CH=CHCO2−, stays as it is: "2+" would
    // read as two charges; so does one with a bracket missing, whose pieces can't be told)
    let depth = 0;
    const paired = toks.every((t) => (depth += t.text === '(' ? 1 : t.text === ')' ? -1 : 0) >= 0) && depth === 0;
    return paired && !/[\d)][+\-−]/.test(text) ? text : label;
  }
  return toks.map((t, i) => t.text + (t.count > 1 || t.explicit ? String(t.count) : '') + (i === toks.length - 1 ? '' : t.charge)).reverse().join('') + charge;
}

/** A typed label as the canvas draws it on an atom whose bond leaves to the right (the group is on the left). */
const drawnOnLeft = (label: string): string =>
  layoutLabel(labelSpec(6, label, 0, 0, 1, 1)!, [{ x: 1, y: 0 }], 10, (t, s) => t.length * s).runs.slice().sort((p, q) => p.dx - q.dx).map((r) => r.text).join('');

/**
 * A label with isotopes in it as it has to be stored to be drawn turned round on the left, the bond at
 * the joining atom. The label layout turns some labels by itself and keeps others as written (with a
 * double bond, a mass number or a charge inside), so each way of writing it is tried: as it is, turned
 * (C¹⁸OOH stored HO¹⁸OC), and turned back with its charge last (NHD+CH3 stored NHDCH3+, drawn H3CDHN+).
 */
function storedForLeft(label: string): string {
  const want = reversedLabel(label, true);
  return [label, want, reversedLabel(want, true)].find((t) => drawnOnLeft(t) === want) ?? want;
}

/**
 * A label turned round group by group, each atom with its hydrogens after it but the one now written first: CH=CH2 → H2C=CH,
 * CH=CHCO2H → HO2CCH=CH. Null for one group, or where a piece can't be turned.
 */
function turnedByGroups(label: string): string | null {
  const groups: Token[][] = [];
  let depth = 0;
  for (const t of tokenize(label)) {
    const last = groups[groups.length - 1];
    // (brackets after an atom hold what is on it, C(=O); at the start, or after a repeat such as (CH2)3, they are a group of their own)
    const joins = depth > 0 || (last && !isBondSign(last[0]) && !isBondSign(t) && (t.text === 'H' || (t.text === '(' && last[0].text !== '(')));
    if (joins) last.push(t); else groups.push([t]);
    if (t.kind === 'other') depth += t.text === '(' ? 1 : t.text === ')' ? -1 : 0;
    if (depth < 0) return null;
  }
  if (groups.length < 2 || depth) return null;
  const written = (g: Token[]) => g.map((t) => t.text + (t.count > 1 || t.explicit ? String(t.count) : '') + t.charge).join('');
  const first = reversedTokens(groups[groups.length - 1]);
  return first === null ? null : first + groups.slice(0, -1).reverse().map(written).join('');
}

/** A label's group with the hydrogens written out on each neutral atom that says none, as CO2H and HO2C are read differently. `order`: of its bond to the structure. */
function withHydrogens(g: MiniGraph, order: number): MiniGraph {
  const used = g.atoms.map((_, i) => (i === 0 ? order : 0));
  for (const b of g.bonds) { used[b.a] += b.order; used[b.b] += b.order; }
  return { ...g, atoms: g.atoms.map((a, i) => (a.hCount !== undefined || a.charge || a.aromatic || a.dummy ? a : { ...a, hCount: implicitHydrogens(a.z, used[i], 0) })) };
}

/** Whether the atom a label joins by is the one written first, C≡CH, CH=CH2, and not the last, as in HC≡C, H2C=CH or PhCH=CH, typed for the left already. */
function startsAtJoin(label: string, group: MiniGraph, order: number): boolean {
  const [first, next] = tokenize(label), z = first && elementNumber(first.text), join = withHydrogens(group, order).atoms[0];
  return z !== undefined && z !== 1 && z === join.z && (next?.text === 'H' ? next.count : 0) === (join.hCount ?? 0);
}

/**
 * A label the layout draws as typed on the left, such as C≡CH, with its bond at the wrong end, written so that the bond meets the
 * joining atom: HC≡C, H2C=CH. Only a way of writing it that is read as the same group, joined by the same atom, and drawn as it is written.
 */
function typedForLeft(label: string, order: number): string {
  if (drawnOnLeft(label) !== label) return label;
  const group = labelGraph(label, order);
  if (!group || group.atoms.length < 2 || !startsAtJoin(label, group, order)) return label;
  return [reversedLabel(label), turnedByGroups(label)].find((t) => {
    // (not one that ends in a bracket, H3CC(=O), whose bond the canvas would draw to what is in it)
    const read = t !== null && t !== label && !/\)\d*$/.test(t) && drawnOnLeft(t) === t ? labelGraph(t, order) : null;
    return read !== null && sameGroupGraph(withHydrogens(group, order), withHydrogens(read, order), 0);
  }) ?? label;
}

/** The element that a label with a double or triple bond, typed for the left already, joins by: the C of HC≡C, H2C=CH and N≡C. */
function joinedElement(label: string, order: number): string | undefined {
  const group = tokenize(label).some(isBondSign) ? labelGraph(label, order) : null;
  return group && !startsAtJoin(label, group, order) ? SYMBOLS[group.atoms[0].z] : undefined;
}

/**
 * A group's label as a sawhorse's atom keeps it: the joining atom's element, its mass number (the
 * atom's own, drawn raised before its symbol) and the rest as text. `left`: the group is left of its
 * atom, where a label that isn't turned round when it is drawn is written so that its bond meets the joining atom (storedForLeft
 * with isotopes in it, else typedForLeft). `order`: its bond's.
 */
export function sawhorseLabel(label: string, left: boolean, order = 1): { el: string; label: string; isotope?: number } {
  const lead = /^[⁰¹²³⁴⁵⁶⁷⁸⁹]*(?=[A-Z])/.exec(label)?.[0] ?? '';
  const bare = label.slice(lead.length);
  const isotopes = saysIsotope(tokenize(label));
  // (the O of ¹⁸OiPr and the N of ¹⁵NiPr, not an Oi or nickel)
  const el = (isotopes ? /^[A-Z](?=iPr|tBu)/.exec(bare)?.[0] : undefined) ?? (left && !isotopes ? joinedElement(label, order) : undefined) ?? /^[A-Z][a-z]?/.exec(bare)?.[0] ?? 'C';
  const turned = (t: string) => (!left ? t : isotopes ? storedForLeft(t) : typedForLeft(t, order));
  const dt = el === 'D' ? 2 : el === 'T' ? 3 : 0;
  if (dt && bare === el) return { el, label: bare, isotope: dt };
  if (!lead) return { el, label: turned(label) };
  const isotope = Number([...lead].map((c) => MASS.indexOf(c)).join(''));
  if (bare === el) return { el, label: bare, isotope };
  // (the atom's mass number is drawn only on a label the reader can see the atom in: else it stays in the text)
  const text = turned(bare), head = massHead(text);
  if (head && !head.dummy && !head.iso && head.z === elementNumber(el)) return { el, label: text, isotope };
  return { el, label: turned(label) };
}

/** Angles the back groups are drawn at: turned by `offset` when they would sit on a front group. */
export function backAngles(front: NewmanGroup[], back: NewmanGroup[], turn: number, offset: number): number[] {
  const angles = back.map((g) => g.angle + turn);
  return isEclipsed(front, back, turn) ? angles.map((a) => a + offset) : angles;
}

/** A back group sits (within a few degrees) behind a front one. */
export function isEclipsed(front: NewmanGroup[], back: NewmanGroup[], turn: number): boolean {
  return back.some((b) => front.some((f) => Math.abs(((b.angle + turn - f.angle + 540) % 360) - 180) < 8));
}

interface Box { x1: number; y1: number; x2: number; y2: number }

/** The size a projection's labels are written at: the one chosen, else 2 points under the drawing's caption text. */
export function newmanTextSize(look: NewmanLook, captionSize: number): number {
  return look.text?.size ?? Math.max(5, captionSize - 2);
}

/** Where one group's bond and label go (drawNewman's layout, worked out before anything is drawn). */
export interface NewmanPlace {
  g: NewmanGroup; rank: 0 | 1 | 2; back: boolean;
  /** The bond, from the atom (or the circle's edge) to its end. */
  from: Vec; tip: Vec;
  /** The label as written (backwards on the left) and the box its letters fill; none for a ring bond. */
  text: string; box: Box | null;
}

/**
 * Where the bonds and labels of a Newman projection go, centred at `c`. Every label is written
 * at the end of its own bond with the bond aimed at the atom it joins (the C of CH3, written H3C
 * on the left), so a label can never come away from its bond. Labels that would touch are kept
 * apart, in this order: one above or below its bond is written the other way round; an eclipsed
 * pair is fanned further apart; the bond of the label that gives way is drawn longer, up to 1.4
 * radii (2.4 when the projection isn't crowded); then the text is made smaller (down to 70%, with
 * `look.text.auto`); and last that bond is drawn longer again, up to 3 radii.
 * Returns the places and the text scale used.
 */
export function layoutNewman(d: Pick<NewmanData, 'front' | 'back' | 'turn' | 'look'>, c: Vec, L: number, measure: (text: string, rank: number, scale: number) => { w: number; h: number }): { places: NewmanPlace[]; scale: number; R: number } {
  const look = d.look;
  const R = look.radius * L, end = R * (1 + look.reach), gap = 0.07 * L;
  const { front, back } = look.ideal ? idealGroups(d.front, d.back) : { front: d.front, back: d.back };
  const ranks = (gs: NewmanGroup[]): (0 | 1 | 2)[] => { const own = gs.filter((g) => g.ring === undefined); const r = sizeRanks(own); return gs.map((g) => (g.ring === undefined ? r[own.indexOf(g)] : 2)); };
  const fr = ranks(front), br = ranks(back);
  const eclipsed = isEclipsed(front, back, d.turn);
  const bothRing = front.some((g) => g.ring !== undefined) && back.some((g) => g.ring !== undefined);
  const jobs = [...front.map((g, i) => ({ g, rank: fr[i], back: false, angle: g.angle })), ...back.map((g, i) => ({ g, rank: br[i], back: true, angle: g.angle + d.turn }))];
  const n = jobs.length;
  const extra = jobs.map(() => 0), flip = jobs.map(() => false);
  // a back bond close behind a front one without being eclipsed (a skew turn) is treated the same
  // way: fanned a little further from it before any bond is drawn longer
  let near = 180;
  for (const b of back) for (const f of front) { const dd = ((b.angle + d.turn - f.angle + 540) % 360) - 180; if (Math.abs(dd) < Math.abs(near)) near = dd; }
  const crowded = eclipsed || Math.abs(near) < 30;
  const fanSign = eclipsed ? Math.sign(look.offset || 1) : Math.sign(near || 1);
  // (a projection made for a chosen dihedral keeps its angles: its labels make room by the other ways)
  const fanMax = look.fixed ? 0 : eclipsed ? 26 : 26 - Math.abs(near);
  let scale = 1, offset = eclipsed ? look.offset : 0;
  const sym = (t: string, last: boolean) => (last ? /[A-Z][a-z]?$/.exec(t)?.[0] ?? t.slice(-1) : /^[⁰¹²³⁴⁵⁶⁷⁸⁹]*[A-Z][a-z]?/.exec(t)?.[0] ?? t.slice(0, 1));
  const lay = (): NewmanPlace[] => jobs.map((j, i) => {
    const u = dir(j.angle + (j.back ? offset : 0));
    const from = j.back ? { x: c.x + u.x * R, y: c.y + u.y * R } : c;
    const tip = { x: c.x + u.x * (end + extra[i]), y: c.y + u.y * (end + extra[i]) };
    if (j.g.ring !== undefined && bothRing) return { g: j.g, rank: j.rank, back: j.back, from, tip, text: '', box: null };
    const fwd = j.g.label, rev = reversedLabel(fwd);
    const single = rev === fwd;
    const upright = Math.abs(u.x) <= 0.26;
    // written backwards on the left; above or below its bond, forwards unless turned round to make room
    const backwards = upright ? flip[i] : u.x < 0;
    const text = backwards ? rev : fwd;
    const m = measure(text, j.rank, scale);
    const hh = 0.36 * m.h;
    // a short name of one piece (Ph, Me, H) above or below its bond sits centred on it
    const centred = single && Math.abs(u.x) <= 0.5 && fwd.length <= 3;
    const wa = centred ? m.w : measure(sym(text, backwards), j.rank, scale).w;
    const t = Math.min(Math.abs(u.x) > 1e-6 ? wa / 2 / Math.abs(u.x) : Infinity, Math.abs(u.y) > 1e-6 ? hh / Math.abs(u.y) : Infinity);
    const gc = { x: tip.x + u.x * (gap + t), y: tip.y + u.y * (gap + t) };
    const x1 = centred ? gc.x - m.w / 2 : backwards ? gc.x + wa / 2 - m.w : gc.x - wa / 2;
    const sub = /\d/.test(text) ? 0.1 * m.h : 0;
    return { g: j.g, rank: j.rank, back: j.back, from, tip, text, box: { x1, y1: gc.y - hh, x2: x1 + m.w, y2: gc.y + hh + sub } };
  });
  /** What touches: [a label, the other label or the bond it touches, whether that is a bond]. */
  const hits = (ps: NewmanPlace[]): [number, number, boolean][] => {
    const out: [number, number, boolean][] = [], e = 0.05 * L;
    for (let i = 0; i < n; i++) {
      const a = ps[i].box;
      if (!a) continue;
      for (let k = i + 1; k < n; k++) { const b = ps[k].box; if (b && a.x1 - e < b.x2 && b.x1 < a.x2 + e && a.y1 - e < b.y2 && b.y1 < a.y2 + e) out.push([i, k, false]); }
      for (let k = 0; k < n; k++) {
        if (k === i) continue;
        const p = ps[k];
        for (let s = 0; s <= 16; s++) {
          const q = { x: p.from.x + ((p.tip.x - p.from.x) * s) / 16, y: p.from.y + ((p.tip.y - p.from.y) * s) / 16 };
          if (q.x > a.x1 - e && q.x < a.x2 + e && q.y > a.y1 - e && q.y < a.y2 + e) { out.push([i, k, true]); break; }
        }
      }
    }
    return out;
  };
  const upright = (i: number) => Math.abs(dir(jobs[i].angle + (jobs[i].back ? offset : 0)).x) <= 0.26;
  const cap = (crowded ? 1.4 : 2.4) * R;
  let ps = lay(), hs = hits(ps);
  for (let round = 0; round < 400 && hs.length; round++) {
    // 1: a label above or below its bond written the other way round, where that frees it
    let better = false;
    for (const i of new Set(hs.flatMap((h) => [h[0], h[1]]))) {
      if (!upright(i) || !ps[i].box) continue;
      flip[i] = !flip[i];
      const h2 = hits(lay());
      if (h2.length < hs.length) { better = true; break; }
      flip[i] = !flip[i];
    }
    if (!better) {
      // which label gives way: the back one, else the longer one
      const [i, k, bond] = hs[0];
      const mover = bond || !ps[k].box ? i : ps[i].back !== ps[k].back ? (ps[i].back ? i : k) : (ps[i].text.length >= ps[k].text.length ? i : k);
      if (crowded && Math.abs(offset) < fanMax && ps[i].back !== ps[k].back) offset += fanSign * 2;
      else if (extra[mover] < cap) extra[mover] += 0.08 * L;
      else if (look.text?.auto && scale > 0.705) scale -= 0.05;
      else if (extra[mover] < 3 * R) extra[mover] += 0.08 * L;
      else break;
    }
    ps = lay(); hs = hits(ps);
  }
  return { places: ps, scale, R };
}

/**
 * Draw the projection centred at `c` (the front atom). Returns what was made (the caller puts it
 * in a frame). Call inside an edit.
 */
export function drawNewman(doc: Doc, m: Measure, d: NewmanData, c: Vec): NewmanParts {
  if (d.kind === 'sawhorse') return drawSawhorse(doc, d, c);
  const out: NewmanParts = { captions: [], arrows: [], shapes: [] };
  const L = doc.style.bondLength, lw = doc.style.lineWidth;
  const look = d.look, tx = look.text;
  const size = (scale: number) => newmanTextSize(look, doc.style.captionSize) * scale;
  const style = (text: string, rank: number, scale: number) => {
    const rl = look.ranks[rank];
    const sized = true;
    return chemRuns(text).map((r) => ({
      ...r, ...(rl.color !== '#000000' ? { color: rl.color } : {}), ...(rl.bold || tx?.bold ? { bold: true } : {}), ...(rl.italic || tx?.italic ? { italic: true } : {}),
      ...(sized ? { size: Math.round(size(scale) * 100) / 100 } : {}), ...(tx?.font ? { font: tx.font } : {}),
    }));
  };
  const seen = new Map<string, { w: number; h: number }>();
  const measure = (text: string, rank: number, scale: number) => {
    const key = `${text}|${rank}|${scale.toFixed(2)}`;
    let v = seen.get(key);
    if (!v) {
      const cap = doc.addCaption({ x: 0, y: 0, runs: style(text, rank, scale), justify: 'left', chem: false });
      const b = m.captionBox(cap);
      doc.removeCaption(cap.id);
      // (a measure that can't measure, as in a test, guesses from the letters)
      v = b.x2 > b.x1 ? { w: b.x2 - b.x1, h: b.y2 - b.y1 } : { w: text.length * 0.6 * size(scale), h: 1.2 * size(scale) };
      seen.set(key, v);
    }
    return v;
  };
  const { places, scale, R } = layoutNewman(d, c, L, measure);
  const bondInk = (rank: number) => (look.ranks[rank].bond ? look.ranks[rank].color : '#000000');
  const line = (a: Vec, b: Vec, color = '#000000'): number => { const id = doc.addShape({ kind: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y, color }).id; out.shapes.push(id); return id; };
  const off = 0.5 * doubleBondGap(doc.style);
  const drawGroupBond = (p: NewmanPlace): number[] => {
    const color = bondInk(p.rank);
    const ord = p.g.order === 2 || p.g.order === 3 ? p.g.order : 1;
    if (ord === 1) return [line(p.from, p.tip, color)];
    const dx = p.tip.x - c.x, dy = p.tip.y - c.y, dl = Math.hypot(dx, dy) || 1;
    const u = { x: dx / dl, y: dy / dl }, n = { x: -u.y, y: u.x };
    const r0 = p.back ? Math.sqrt(Math.max(0, R * R - off * off)) : 0;
    const ids: number[] = [];
    if (ord === 3) ids.push(line(p.from, p.tip, color));
    for (const s of [-1, 1]) {
      const start = p.back
        ? { x: c.x + u.x * r0 + n.x * s * off, y: c.y + u.y * r0 + n.y * s * off }
        : { x: p.from.x + n.x * s * off, y: p.from.y + n.y * s * off };
      const tip = { x: p.tip.x + n.x * s * off, y: p.tip.y + n.y * s * off };
      ids.push(line(start, tip, color));
    }
    return ids;
  };
  const bonds = new Map<NewmanPlace, number[]>();
  // back bonds first, from the circle out; then the circle; then the front bonds from its middle
  for (const p of places) if (p.back) bonds.set(p, drawGroupBond(p));
  out.shapes.push(doc.addShape({ kind: 'oval', x1: c.x - R, y1: c.y - R, x2: c.x + R, y2: c.y + R, color: '#000000', filled: true, fillColor: '#ffffff' }).id);
  for (const p of places) if (!p.back) bonds.set(p, drawGroupBond(p));
  const dotR = (look.dotSize ?? 1.6) * lw;
  if (look.dot) out.shapes.push(doc.addShape({ kind: 'oval', x1: c.x - dotR, y1: c.y - dotR, x2: c.x + dotR, y2: c.y + dotR, color: '#000000', filled: true, fillColor: '#000000', lineWidth: 0 }).id);
  // the rest of a ring through the bond: an arc from one ring bond's end to the other's, bowed away from the middle
  const fTip = places.find((p) => !p.back && p.g.ring !== undefined && !p.box), bTip = places.find((p) => p.back && p.g.ring !== undefined && !p.box);
  if (fTip && bTip) {
    out.arrows.push(ringArc(doc, look, c, fTip.tip, bTip.tip));
    if ((look.arc ?? OLD_RING_ARC).bonds) for (const p of [fTip, bTip]) for (const id of bonds.get(p) ?? []) doc.updateShape(id, { color: (look.arc ?? OLD_RING_ARC).color });
  }
  for (const p of places) {
    if (!p.box) continue;
    const cap = doc.addCaption({ x: 0, y: 0, runs: style(p.text, p.rank, scale), justify: 'left', chem: false });
    const b = m.captionBox(cap);
    const sub = /\d/.test(p.text) ? 0.1 * (p.box.y2 - p.box.y1) / 0.82 : 0;
    const cy = (p.box.y1 + p.box.y2 - sub) / 2;
    doc.updateCaption(cap.id, { x: cap.x + p.box.x1 - b.x1, y: cap.y + cy - (b.y1 + b.y2) / 2 });
    out.captions.push(cap.id);
  }
  if (look.rs && d.centres) {
    const rs0 = cleanCentre(d.centres[0]).rs, rs1 = cleanCentre(d.centres[1]).rs;
    const rsSize = Math.round(Math.max(5.5, 0.72 * size(scale) * (stereoLook.size / 75)) * 100) / 100;
    const placeRs = (rs: 'R' | 'S', isBack: boolean, avoidBoxes: Box[]) => {
      const text = stereoText(rs);
      const runs = [{ text, italic: true, size: rsSize, ...(tx?.font ? { font: tx.font } : {}) }];
      const cap = doc.addCaption({ x: 0, y: 0, runs, justify: 'left', chem: false });
      const cb = m.captionBox(cap);
      const cw = cb.x2 > cb.x1 ? cb.x2 - cb.x1 : text.length * 0.56 * rsSize;
      const ch = cb.y2 > cb.y1 ? cb.y2 - cb.y1 : rsSize;
      const gapTo = (q: Vec, o: Vec) => Math.hypot(Math.max(Math.abs(o.x - q.x) - cw / 2, 0), Math.max(Math.abs(o.y - q.y) - ch / 2, 0));
      const segs = places.filter((p) => isBack || !p.back).map((p): [Vec, Vec] => [p.from, p.tip]);
      const toSeg = (q: Vec, [a, b]: [Vec, Vec]) => {
        let dist = Infinity;
        for (let i = 0; i <= 12; i++) dist = Math.min(dist, gapTo(q, { x: a.x + ((b.x - a.x) * i) / 12, y: a.y + ((b.y - a.y) * i) / 12 }));
        return dist;
      };
      const radii = isBack ? [R + 0.38 * L, R + 0.52 * L, R + 0.68 * L] : [0.46 * R, 0.54 * R, 0.38 * R];
      let best = { x: c.x, y: c.y + (isBack ? R + 0.45 * L : 0.48 * R) }, bestScore = -Infinity;
      for (const r of radii) for (let deg = 0; deg < 360; deg += 10) {
        const q = { x: c.x + r * Math.sin(deg * RAD), y: c.y - r * Math.cos(deg * RAD) };
        let sc = segs.length ? Math.min(...segs.map((sg) => toSeg(q, sg))) : L;
        if (!isBack) {
          const cornerR = Math.hypot(Math.abs(q.x - c.x) + cw / 2, Math.abs(q.y - c.y) + ch / 2);
          sc = Math.min(sc, R - cornerR + 0.08 * L);
        } else {
          const innerR = Math.hypot(Math.max(Math.abs(q.x - c.x) - cw / 2, 0), Math.max(Math.abs(q.y - c.y) - ch / 2, 0));
          sc = Math.min(sc, innerR - R);
        }
        for (const bx of avoidBoxes) {
          sc = Math.min(sc, Math.hypot(Math.max(bx.x1 - (q.x + cw / 2), q.x - cw / 2 - bx.x2, 0), Math.max(bx.y1 - (q.y + ch / 2), q.y - ch / 2 - bx.y2, 0)));
        }
        // Slight preference for bottom-center inside the circle, and upper/side gaps outside
        const pref = isBack ? -0.01 * Math.abs(((deg - 60 + 540) % 360) - 180) / 180 * L : -0.015 * Math.abs(deg - 180) / 180 * L;
        const total = Math.min(sc, 0.16 * L) + 0.15 * sc + pref - (isBack ? 0.04 * (r - R) : 0);
        if (total > bestScore + 1e-6) { bestScore = total; best = q; }
      }
      doc.updateCaption(cap.id, {
        x: cap.x + (best.x - cw / 2) - (cb.x2 > cb.x1 ? cb.x1 : 0),
        y: cap.y + best.y - (cb.y2 > cb.y1 ? (cb.y1 + cb.y2) / 2 : -0.35 * ch),
      });
      out.captions.push(cap.id);
      avoidBoxes.push({ x1: best.x - cw / 2, y1: best.y - ch / 2, x2: best.x + cw / 2, y2: best.y + ch / 2 });
    };
    const avoidBoxes: Box[] = places.map((p) => p.box).filter((b): b is Box => b !== null);
    if (rs0) placeRs(rs0, false, avoidBoxes);
    if (rs1) placeRs(rs1, true, avoidBoxes);
  }
  out.scale = scale;
  return out;
}

/** The arc that stands for the rest of a ring, from one ring bond's end to the other's. */
function ringArc(doc: Doc, look: NewmanLook, c: Vec, f: Vec, b: Vec): number {
  const mid = { x: (f.x + b.x) / 2 - c.x, y: (f.y + b.y) / 2 - c.y };
  const chord = { x: b.x - f.x, y: b.y - f.y };
  const outward = chord.x * mid.y - chord.y * mid.x;
  const sweep = (outward > 0 ? -1 : 1) * 110 * RAD;
  const arc = look.arc ?? OLD_RING_ARC, ink = arc.color.toLowerCase() === '#000000' ? {} : { color: arc.color };
  return doc.addArrow({ tail: f, head: b, headStyle: 'none', tailStyle: 'none', headType: 'solid', line: arc.line, noGo: false, equilibrium: false, sweep, headLength: 0, headWidth: 0, ...ink } as Omit<Arrow, 'id'>).id;
}

/** How the sawhorse is seen: from above and to one side, the back atom up and to the right. */
export const SAWHORSE = { yaw: 48, pitch: 32, sep: 2.0, arm: 1.25 };

/** A point of the sawhorse's model (x right, y up, z along the bond away from the reader) as seen: across, up, and toward the reader. */
function sawView(x: number, y: number, z: number): [number, number, number] {
  const yaw = SAWHORSE.yaw * RAD, pitch = SAWHORSE.pitch * RAD;
  const x1 = x * Math.cos(yaw) + z * Math.sin(yaw), z1 = -x * Math.sin(yaw) + z * Math.cos(yaw);
  return [x1, y * Math.cos(pitch) + z1 * Math.sin(pitch), y * Math.sin(pitch) - z1 * Math.cos(pitch)];
}

const det3 = (a: number[], b: number[], c: number[]) => a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);

/**
 * Which of an atom's three groups is drawn as a solid wedge and which as a hashed wedge, so the
 * drawing read as an ordinary wedge-and-hash structure has the atom's real handedness: `subs`
 * are the groups and `other` the other atom of the bond, each as seen (across, up, toward the
 * reader) from the atom. The group nearest the reader is the wedge and the farthest the hash
 * where that reads true; otherwise the next best pair that does. Null when there aren't three groups.
 */
export function sawhorseWedges(subs: [number, number, number][], other: [number, number, number]): { wedge: number; hash: number } | null {
  if (subs.length !== 3) return null;
  const real = Math.sign(det3(subs[0], subs[1], subs[2]) - det3(other, subs[1], subs[2]) + det3(other, subs[0], subs[2]) - det3(other, subs[0], subs[1]));
  const pairs: { wedge: number; hash: number; score: number }[] = [];
  for (let w = 0; w < 3; w++) for (let h = 0; h < 3; h++) {
    if (w === h) continue;
    const flat = (i: number): number[] => [subs[i][0], subs[i][1], i === w ? 1 : i === h ? -1 : 0];
    const o = [other[0], other[1], 0];
    const read = Math.sign(det3(flat(0), flat(1), flat(2)) - det3(o, flat(1), flat(2)) + det3(o, flat(0), flat(2)) - det3(o, flat(0), flat(1)));
    if (read === real && real !== 0) pairs.push({ wedge: w, hash: h, score: subs[w][2] - subs[h][2] });
  }
  pairs.sort((p, q) => q.score - p.score);
  return pairs[0] ? { wedge: pairs[0].wedge, hash: pairs[0].hash } : null;
}

/**
 * A sawhorse, drawn as a structure of its own (atoms and bonds, so its labels sit on its bonds as
 * in any structure and it opens in ChemDraw as one): the front atom at `c`, each group leaving
 * its atom at the tetrahedral angle, and (with `look.wedges`) a wedge and a hashed wedge on each
 * atom showing which groups point toward and away from the reader.
 */
function drawSawhorse(doc: Doc, d: NewmanData, c: Vec): NewmanParts {
  const out: NewmanParts = { captions: [], arrows: [], shapes: [], atoms: [] };
  const L = doc.style.bondLength, look = d.look, tx = look.text;
  const { front, back } = look.ideal ? idealGroups(d.front, d.back) : { front: d.front, back: d.back };
  const ranks = (gs: NewmanGroup[]): (0 | 1 | 2)[] => { const own = gs.filter((g) => g.ring === undefined); const r = sizeRanks(own); return gs.map((g) => (g.ring === undefined ? r[own.indexOf(g)] : 2)); };
  const sep = SAWHORSE.sep * L, arm = SAWHORSE.arm * L;
  const page = (v: [number, number, number]): Vec => ({ x: c.x + v[0], y: c.y - v[1] });
  const ringBoth = front.some((g) => g.ring !== undefined) && back.some((g) => g.ring !== undefined);
  // (an atom label is drawn at the drawing's label size times its scale, not at the caption size)
  const scale = doc.style.labelSize ? newmanTextSize(look, doc.style.captionSize) / doc.style.labelSize : undefined;
  const ends: { ring: boolean; front: boolean; at: Vec }[] = [];
  /** Each group's bond (from its atom to the group) and about half the width of its name. */
  const tips: { from: Vec; at: Vec; box: Box | null }[] = [];
  // each atom as the structure's (an O or N of a C–O or C–N bond stays O or N; review #412)
  // every hydrogen on either atom is drawn as one of its groups, so an atom other than carbon is
  // labelled with its bare symbol, which has no hydrogens of its own (nitromethane's N+ is not NH+,
  // a sulfoxide's S is not SH: the groups' bonds are all drawn single)
  const centre = (z0: number, saved?: NewmanCentre) => {
    const k = cleanCentre(saved);
    return doc.addAtom(page(sawView(0, 0, z0)).x, page(sawView(0, 0, z0)).y, k.z, {
      ...(look.rs ? { showStereo: true } : {}), ...(k.z !== 6 ? { label: SYMBOLS[k.z] } : {}),
      ...(k.charge ? { charge: k.charge } : {}), ...(k.isotope ? { isotope: k.isotope } : {}), ...(k.radical ? { radical: k.radical } : {}),
    });
  };
  const cf = centre(0, d.centres?.[0]), cbk = centre(sep, d.centres?.[1]);
  out.atoms!.push(cf.id, cbk.id);
  doc.addBond(cf.id, cbk.id);
  const side = (gs: NewmanGroup[], atom: number, z0: number, dz: number, turn: number, isFront: boolean) => {
    const rk = ranks(gs);
    const s = 0.943 * arm;
    const model = gs.map((g) => [Math.sin((g.angle + turn) * RAD) * s, Math.cos((g.angle + turn) * RAD) * s, z0 + dz * arm] as const);
    const seen = model.map((p) => sawView(p[0], p[1], p[2]));
    const own = sawView(0, 0, z0), far = sawView(0, 0, z0 === 0 ? sep : 0);
    const rel = (v: [number, number, number]): [number, number, number] => [v[0] - own[0], v[1] - own[1], v[2] - own[2]];
    const marks = look.wedges ? sawhorseWedges(seen.map(rel), rel(far)) : null;
    gs.forEach((g, i) => {
      const p = page(seen[i]);
      const rl = look.ranks[rk[i]];
      const ring = g.ring !== undefined && ringBoth;
      // (left as the label's layout reads the bond: its direction from the group back to its atom)
      const { el, label, isotope } = sawhorseLabel(g.label, (page(own).x - p.x) / (Math.hypot(page(own).x - p.x, page(own).y - p.y) || 1) > 1e-3, g.order === 2 || g.order === 3 ? g.order : 1);
      // a label such as Ac (acetyl), Pr (propyl) or Ar (aryl) is a group on a carbon, not actinium, praseodymium or argon (review F063)
      const group = GROUP_LIKE.has(el) || el === 'Ar';
      const plain = ring || (label === el && elementNumber(el) !== undefined && !group);
      // the label's bold (its face) and italic (each of its characters marked italic, as a label is
      // drawn in italics; review F437), as a Newman projection writes them
      const bold = rl.bold || tx?.bold, italic = !ring && (rl.italic || tx?.italic);
      // (an element written alone gets its symbol as a label, so its letters can be italic)
      const labelled = !plain || italic;
      const a = doc.addAtom(p.x, p.y, ring || group ? 6 : elementNumber(el) ?? 6, {
        // (with the SMILES of a group its label can't hold, NH2+CH3 or C¹⁸OOH: groupSmiles)
        ...(isotope && !ring ? { isotope } : {}), ...(labelled ? { label, ...(g.group ? { group: g.group } : {}) } : {}), ...(rl.color !== '#000000' && !ring ? { color: rl.color } : {}),
        ...(scale && Math.abs(scale - 1) > 0.01 ? { s: scale } : {}), ...(tx?.font ? { font: tx.font } : {}), ...(bold ? { face: 1 } : {}),
        ...(italic ? { labelMarks: writeMark({ italic: true }).repeat(label.length) } : {}),
      });
      out.atoms!.push(a.id);
      const display = marks?.wedge === i ? 'wedge' : marks?.hash === i ? 'hashWedge' : 'solid';
      const bondOrder = g.order === 2 || g.order === 3 ? g.order : 1;
      doc.addBond(atom, a.id, bondOrder, bondOrder === 1 ? display : 'solid', rl.bond && !ring ? { color: rl.color } : {});
      if (ring) ends.push({ ring: true, front: isFront, at: p });
      {
        // about the box its name fills: it starts on the atom and runs away from the bond
        const ls = doc.style.labelSize * (scale ?? 1), wd = ring ? 0 : 0.62 * ls * Math.max(1, g.label.replace(/\d/g, '').length + 0.5 * g.label.replace(/\D/g, '').length), left = p.x < page(own).x;
        tips.push({ from: page(own), at: p, box: ring ? null : { x1: left ? p.x + 0.4 * ls - wd : p.x - 0.4 * ls, x2: left ? p.x + 0.4 * ls : p.x - 0.4 * ls + wd, y1: p.y - 0.5 * ls, y2: p.y + 0.6 * ls } });
      }
    });
  };
  side(back, cbk.id, sep, 0.333, d.turn, false);
  side(front, cf.id, 0, -0.333, 0, true);
  if (look.rs) {
    // R/S labels in the clearest spot beside each atom: as far as can be from every bond and
    // group label of the drawing (they can be dragged like any stereo label)
    const size = stereoSize(doc.style.labelSize) * (scale ?? 1), w = (stereoLook.parens ? 1.75 : 0.95) * size;
    const segs: [Vec, Vec][] = [[cf, cbk], ...tips.map((t): [Vec, Vec] => [t.from, t.at])];
    const h = 0.8 * size;
    // how far a point is from the label's box when the label is centred at q
    const gapTo = (q: Vec, o: Vec) => Math.hypot(Math.max(Math.abs(o.x - q.x) - w / 2, 0), Math.max(Math.abs(o.y - q.y) - h / 2, 0));
    const toSeg = (q: Vec, [m, n]: [Vec, Vec]) => { let d = Infinity; for (let i = 0; i <= 12; i++) d = Math.min(d, gapTo(q, { x: m.x + ((n.x - m.x) * i) / 12, y: m.y + ((n.y - m.y) * i) / 12 })); return d; };
    const taken: Vec[] = [];
    const [ atom0, atom1 ] = [cf, cbk];
    [atom0, atom1].forEach((atom, idx) => {
      const savedRs = d.centres ? cleanCentre(d.centres[idx]).rs : undefined;
      if (d.centres && !savedRs && !d.link) return;
      let best = { x: atom.x, y: atom.y + 0.6 * L }, score = -Infinity;
      for (const r of [0.5 * L, 0.65 * L, 0.8 * L, 0.95 * L, 1.1 * L]) for (let deg = 0; deg < 360; deg += 10) {
        const q = { x: atom.x + r * Math.sin(deg * RAD), y: atom.y - r * Math.cos(deg * RAD) };
        let sc = Math.min(...segs.map((sg) => toSeg(q, sg)));
        for (const t of tips) if (t.box) sc = Math.min(sc, Math.hypot(Math.max(t.box.x1 - (q.x + w / 2), q.x - w / 2 - t.box.x2, 0), Math.max(t.box.y1 - (q.y + h / 2), q.y - h / 2 - t.box.y2, 0)));
        for (const o of taken) sc = Math.min(sc, gapTo(q, o) - w / 2);
        // clear by a comfortable margin is enough; past that, nearer its atom is better
        sc = Math.min(sc, 0.16 * L) - 0.05 * (r - 0.5 * L);
        if (sc > score + 1e-6) { score = sc; best = q; }
      }
      taken.push(best);
      doc.updateAtom(atom.id, {
        stereoLabel: {
          text: savedRs ? stereoText(savedRs) : '',
          // (one with no text of its own is placed as if in parentheses: StereoPlacer)
          dx: best.x - atom.x - (savedRs ? w : 1.75 * size) / 2,
          dy: best.y - atom.y + 0.36 * size,
          size,
          italic: true,
          ...(savedRs ? { manual: true } : {}),
        },
      });
    });
  }
  const f = ends.find((e) => e.front), b = ends.find((e) => !e.front);
  if (f && b) out.arrows.push(ringArc(doc, look, c, f.at, b.at));
  return out;
}

/**
 * Draw a projection in a frame of its own centred at `c`, or draw the one in frame `id` again
 * (what it drew before goes). Returns the frame's id. Call inside an edit.
 */
export function putNewman(doc: Doc, m: Measure, d: NewmanData, c: Vec, id?: number): number {
  const old = id !== undefined ? doc.shapes.get(id) : undefined;
  // (a frame changed in another program is redrawn too, in this edit's undo step; review F1d-R01)
  frameRedrawn(doc, old);
  const was = readLabels(doc, old);
  if (old?.frame) {
    for (const x of old.frame.captions) doc.removeCaption(x);
    for (const x of old.frame.arrows) doc.removeArrow(x);
    for (const x of old.frame.shapes) doc.removeShape(x);
    for (const x of old.frame.atoms) if (doc.atoms.has(x)) doc.removeAtom(x);
  }
  const parts = drawNewman(doc, m, d, c);
  // (drawn again hidden or locked, its lines stay hidden or locked with it)
  keepHideLock(doc, old, parts.shapes);
  const pad = 0.2 * doc.style.bondLength;
  const frame: Frame = { atoms: parts.atoms ?? [], captions: parts.captions, arrows: parts.arrows, shapes: parts.shapes, padX: pad, padY: pad, fit: true };
  const b = frameBox(doc, frame, m) ?? { x1: c.x - 20, y1: c.y - 20, x2: c.x + 20, y2: c.y + 20 };
  const name = d.kind === 'newman' ? 'Newman projection' : 'Sawhorse projection';
  // (looks set on its labels by hand stay)
  const madeLabels = keepLabels(doc, was, frame);
  if (old) { doc.updateShape(old.id, { ...b, frame, newman: d, madeLabels, editedOutside: undefined }); return old.id; }
  return doc.addShape({ kind: 'geo', geo: 'rect', ...b, filled: false, lineWidth: 0, color: '#000000', frame, newman: d, name, madeLabels }).id;
}

/** Where a projection's front atom was drawn (the centre it is drawn round again). */
export function newmanCentre(doc: Doc, s: Shape): Vec | null {
  const f = s.frame;
  if (!f || !s.newman) return null;
  const circle = f.shapes.map((id) => doc.shapes.get(id)).find((x) => x?.kind === 'oval');
  if (circle && s.newman.kind === 'newman') return { x: (circle.x1 + circle.x2) / 2, y: (circle.y1 + circle.y2) / 2 };
  // a sawhorse drawn as a structure: its front atom is the first one made
  const fa = f.atoms.length ? doc.atoms.get(f.atoms[0]) : undefined;
  if (fa) return { x: fa.x, y: fa.y };
  // an older sawhorse, drawn in lines: the front atom starts the most lines (its bonds and the one to the back atom)
  const starts = new Map<string, { p: Vec; n: number }>();
  for (const id of f.shapes) {
    const x = doc.shapes.get(id);
    if (x?.kind !== 'line') continue;
    const k = `${Math.round(x.x1 * 100)},${Math.round(x.y1 * 100)}`;
    const e = starts.get(k) ?? { p: { x: x.x1, y: x.y1 }, n: 0 };
    e.n++;
    starts.set(k, e);
  }
  let best: { p: Vec; n: number } | null = null;
  for (const e of starts.values()) if (!best || e.n > best.n) best = e;
  return best ? best.p : null;
}

/** The projection a thing belongs to (its frame's id), if any. */
export function newmanFrameOf(doc: Doc, kind: 'atom' | 'bond' | 'caption' | 'arrow' | 'shape', id: number): number | null {
  if (kind === 'shape' && doc.shapes.get(id)?.newman) return id;
  for (const s of doc.shapes.values()) {
    if (!s.newman || !s.frame) continue;
    const f = s.frame;
    if (kind === 'caption' && f.captions.includes(id)) return s.id;
    if (kind === 'arrow' && f.arrows.includes(id)) return s.id;
    if (kind === 'shape' && f.shapes.includes(id)) return s.id;
    if (kind === 'atom' || kind === 'bond') {
      const atom = kind === 'atom' ? id : doc.bonds.get(id)?.a1;
      if (atom !== undefined && frameMembers(doc, f).atoms.has(atom)) return s.id;
    }
  }
  return null;
}

/**
 * The viewing-direction mark on the structure (an eye looking along the bond at its front atom,
 * with a dotted arrow), as in textbook figures. The eye is side on: its lids meet at the corner
 * farthest from the bond and open toward it, with the eyeball's curve across the opening.
 * Returns what was made. Call inside an edit.
 */
export function drawEyeMark(doc: Doc, front: Vec, back: Vec, color = '#1a56db', eye: EyeStyle = 'plain'): { arrows: number[]; shapes: number[] } {
  const L = doc.style.bondLength, lw = doc.style.lineWidth;
  const ux = (front.x - back.x), uy = (front.y - back.y), l = Math.hypot(ux, uy) || 1;
  const u = { x: ux / l, y: uy / l }, n = { x: -u.y, y: u.x };
  // a point `a` bond lengths along the bond (away from it) and `k` across it from `o`
  const at = (o: Vec, a: number, k: number): Vec => ({ x: o.x + (u.x * a + n.x * k) * L, y: o.y + (u.y * a + n.y * k) * L });
  const tip = at(front, 0.35, 0), tail = at(front, 1.9, 0);
  const arrows: number[] = [], shapes: number[] = [];
  const arc = (t: Vec, h: Vec, deg: number) => arrows.push(doc.addArrow({ tail: t, head: h, headStyle: 'none', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: deg * RAD, headLength: 0, headWidth: 0, color } as Omit<Arrow, 'id'>).id);
  const line = (p: Vec, q: Vec) => shapes.push(doc.addShape({ kind: 'line', x1: p.x, y1: p.y, x2: q.x, y2: q.y, color }).id);
  arrows.push(doc.addArrow({ tail, head: tip, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'dashed', noGo: false, equilibrium: false, sweep: 0, headLength: lw * 7, headWidth: lw * 2.6, color } as Omit<Arrow, 'id'>).id);
  // the opening's middle sits `o` past the arrow's tail; the lids are `s` long
  const s = 0.6, o = 0.33, w = s * 0.62;
  const corner = at(tail, o + s, 0), lid1 = at(tail, o, w), lid2 = at(tail, o, -w);
  if (eye === 'almond') { arc(corner, lid1, -28); arc(lid2, corner, -28); }
  else if (eye === 'lashes') { line(corner, at(tail, o - 0.08, w + 0.05)); line(corner, at(tail, o - 0.08, -w - 0.05)); }
  else { line(corner, lid1); line(corner, lid2); }
  arc(lid1, lid2, 110);
  if (eye === 'inner' || eye === 'lashes') arc(at(tail, o + 0.2, 0.2), at(tail, o + 0.2, -0.2), 110);
  if (eye === 'pupil' || eye === 'almond') {
    const c = at(tail, o + 0.02, 0), r = 0.085 * L;
    shapes.push(doc.addShape({ kind: 'oval', x1: c.x - r, y1: c.y - r, x2: c.x + r, y2: c.y + r, color, filled: true, fillColor: color }).id);
  }
  return { arrows, shapes };
}

/** A caption's look, for tests. */
export const captionText = (c: Caption): string => c.runs.map((r) => r.text).join('');

/** An atom by its id: as it is now, or as it was before an edit. */
type AtomAt = (id: number) => Atom | undefined;

/**
 * Which way round a stereocenter is drawn: +1 or -1 (its neighbors in id order), 0 when the drawing
 * shows none. Read from its wedges and hashes (stereoAnchor: a wedge says nothing about the atom at
 * its wide end), an H-Dot or H-Dash, or, with `deep`, its atoms' depths (a chair). A mirror image
 * turns it over; moving or turning the structure in the page doesn't.
 */
function handOf(doc: Doc, id: number, at: AtomAt, deep: boolean): 1 | -1 | 0 {
  const here = at(id);
  const nbrs = (doc.adj.get(id) ?? []).map((x) => doc.bonds.get(x)!).filter((b) => b && !outsideValence(b))
    .map((b) => ({ b, id: b.a1 === id ? b.a2 : b.a1 })).sort((p, q) => p.id - q.id);
  if (!here || nbrs.length < 3) return 0;
  const marks = nbrs.map(({ b }) => { const s = stereoSense(b); return s && s !== 'either' && stereoAnchor(doc, b) === id ? (s === 'up' ? 1 : -1) : 0; });
  const marked = marks.some((z) => z !== 0);
  if (!marked && !here.hDot && !deep) return 0;
  const v: number[][] = [];
  for (const [i, n] of nbrs.entries()) {
    const a = at(n.id);
    if (!a) return 0;
    const byDepth = !marked && !here.hDot;
    const d = [a.x - here.x, a.y - here.y, byDepth ? (a.depth ?? 0) - (here.depth ?? 0) : 0];
    const l = Math.hypot(...d);
    // (an atom drawn on top of it: no telling)
    if (!(l > 1e-9)) return 0;
    v.push([d[0] / l, d[1] / l, byDepth ? d[2] / l : marks[i]]);
  }
  // the ring-fusion hydrogen of an H-Dot points at the reader, of an H-Dash away
  if (!marked && here.hDot && v.length === 3) v.push([0, 0, here.hDot === 'dot' ? 1 : -1]);
  const minus = (p: number[], q: number[]) => p.map((t, k) => t - q[k]);
  const vol = v.length === 3 ? det3(v[0], v[1], v[2]) : v.length === 4 ? det3(minus(v[1], v[0]), minus(v[2], v[0]), minus(v[3], v[0])) : 0;
  if (Math.abs(vol) >= 0.05) return vol > 0 ? 1 : -1;
  if (!marked) return 0;
  // (no reading everyone agrees on: IUPAC 2006 recommendations, ST-1.2.12 and ST-1.1.10; it turns over in a mirror image, which is what counts here)
  // a T, a cross with a wedge opposite a hash, or a metal's five or six bonds: the order its neighbors come in round it
  const round = nbrs.map((_, i) => ({ i, a: Math.atan2(v[i][1], v[i][0]) })).sort((p, q) => p.a - q.a || p.i - q.i).map((x) => x.i);
  const first = round.indexOf(0), n = round.length;
  const way = round[(first + 1) % n] < round[(first + n - 1) % n] ? 1 : -1;
  return (way * marks.find((z) => z !== 0)!) as 1 | -1;
}

/** What a key made since stereocenters and radicals count in starts with (the ones saved before start with an atom's id). */
const KEY_2 = '2;';

/**
 * The structure as far as its projection cares: its atoms (ids, elements, labels, charges,
 * isotopes, radicals, ring-fusion hydrogens, points of attachment), bonds (orders and wedges, which way round), which
 * way round each stereocenter is (on a Haworth ring, the side each group is on), and its numbered repeat groups, whose units the projection is worked out with (no
 * groups, no more key), not where they are drawn. `like`: a key to write it in the form of
 * (one saved by an earlier version has no radicals, stereocenters or repeat groups). `at`: its atoms as they
 * were before an edit. (A key saved before the sides of a Haworth ring's groups counted is compared without them.)
 */
export function structureKey(doc: Doc, ids: Iterable<number>, like = KEY_2, at: AtomAt = (id) => doc.atoms.get(id)): string {
  const full = like.startsWith(KEY_2);
  const set = [...ids].filter((id) => doc.atoms.has(id)).sort((p, q) => p - q);
  const inSet = new Set(set);
  const atoms = set.map((id) => { const a = at(id)!; return `${id}:${a.z}:${a.label ?? ''}:${a.charge}:${a.isotope}${full && a.radical ? `:${a.radical}` : ''}${full && a.hDot ? `:h${a.hDot}` : ''}${full && a.attach ? `:*${a.attach}` : ''}`; });
  const bonds: string[] = [];
  for (const id of set) for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid);
    if (b && b.a1 === id && inSet.has(b.a2)) bonds.push(`${b.a1}-${b.a2}:${b.order}:${b.display}`);
  }
  const key = atoms.join(',') + '|' + bonds.sort().join(',');
  if (!full) return key;
  // (a drawing in perspective shows its stereocenters by its depths)
  const deep = set.some((id) => at(id)!.depth !== undefined) ? possibleStereocentres(doc, set) : null;
  const hands = set.map((id) => { const h = handOf(doc, id, at, !!deep?.has(id)); return h ? `${id}${h > 0 ? '+' : '-'}` : ''; }).filter(Boolean);
  const groups = repeatGroups(doc).filter((g) => g.count !== null && g.count !== 1 && g.inner.some((id) => inSet.has(id)))
    .map((g) => `${g.count}*${[...g.inner].sort((p, q) => p - q).join('+')}`);
  // (a Haworth ring's groups are above or below it, with no wedge or depth: the side each stands on)
  // (`^` at the start says that they were looked for, also where there are none)
  const old = like !== KEY_2 && !like.startsWith(`${KEY_2}^`);
  const sides = old ? [] : haworthFaces(doc, inSet).flatMap((h) => [...h.toward].map(([bond, side]) => `${bond}${side > 0 ? '^' : '_'}`)).sort();
  return `${KEY_2}${old ? '' : '^'}${key}|${[...hands, ...sides].join(',')}${groups.length ? '|' + groups.sort().join(',') : ''}`;
}

/**
 * The key of the whole structure an atom belongs to as it is now. A key taken over a list of atoms made
 * earlier does not see an atom bonded to them since; this one does. `like`: the key it is to be compared
 * with, so one saved by an earlier version is met in its own form.
 */
export function fragmentKey(doc: Doc, atom: number, like?: string): string {
  return structureKey(doc, doc.fragmentOf(atom), like);
}

/** Draw a projection's viewing mark at the bond as it is now drawn, with its look's eye (the old one goes). Returns the mark. Call inside an edit. */
export function putMark(doc: Doc, d: NewmanData, color: string): NewmanData['mark'] {
  const was = (d.mark?.shapes ?? []).flatMap((x) => doc.shapes.get(x) ?? []), wasArrows = (d.mark?.arrows ?? []).flatMap((x) => doc.arrows.get(x) ?? []);
  if (d.mark) {
    for (const x of d.mark.arrows) doc.removeArrow(x);
    for (const x of d.mark.shapes) doc.removeShape(x);
  }
  const f = d.link && doc.atoms.get(d.link.front), b = d.link && doc.atoms.get(d.link.back);
  if (!f || !b) return undefined;
  // (the mark's own eye says only how it was drawn, to find it by on opening a file)
  const eye = d.look.eye ?? 'plain';
  const drawn = drawEyeMark(doc, f, b, color, eye);
  // (one hidden or locked in the Layers panel stays so when it is drawn again)
  // line by line, or all of them where another eye has other lines
  const all = was.length ? { ...was[0], hidden: was.every((s) => s.hidden), locked: was.every((s) => s.locked) } : undefined;
  drawn.shapes.forEach((x, i) => keepHideLock(doc, was.length === drawn.shapes.length ? was[i] : all, [x]));
  // (its arrows too, which the panel lists and hides by themselves)
  const allArrows = wasArrows.length > 0 && wasArrows.every((r) => r.hidden);
  drawn.arrows.forEach((x, i) => { if (wasArrows.length === drawn.arrows.length ? wasArrows[i].hidden : allArrows) doc.updateArrow(x, { hidden: true }); });
  return { ...drawn, color, at: [f.x, f.y, b.x, b.y], ...(eye !== 'plain' ? { eye } : {}) };
}

/** A projection given another look: its viewing mark is drawn again where that look has another eye (one moved by hand stays put otherwise). Call inside an edit. */
export function remarked(doc: Doc, d: NewmanData): NewmanData {
  if (!d.link || !d.mark || (d.mark.eye ?? 'plain') === (d.look.eye ?? 'plain')) return d;
  return { ...d, mark: putMark(doc, d, d.mark.color) };
}

/**
 * After a change: a linked projection's viewing mark follows its bond when the structure moves,
 * and the projections whose structure changed (an atom, label, bond or wedge) are returned, to be
 * worked out again. One whose bond is gone lets go of it. Call inside an edit (doc.beforeCommit).
 */
/** The undo step a stale projection's recalculation joins, with the structure as that step left it. */
export interface StaleStep { step: object | undefined; key: string }

/**
 * The step a projection reported stale again belongs to: the one it had while the structure is as
 * that step left it (a move since changes no structure: the recalculation still belongs to the
 * edit that changed it), otherwise the last step, which changed it again. (coordinators #932)
 */
export function staleStep(had: StaleStep | undefined, key: string, last: object | undefined): StaleStep {
  return had && had.key === key ? had : { step: last, key };
}

/** Whether an edit changed the number on a bracket of this structure's (`before`: the shapes as they were, by 's' and id), or put one there or took it away. */
function unitsChanged(doc: Doc, frag: ReadonlySet<number>, before: ReadonlyMap<string, unknown>): boolean {
  const units = (s: Shape | null | undefined) => (s?.kind === 'bracket' && s.repeat ? repeatCount(s.repeat) ?? s.repeat.trim() : 1);
  const at = (s: Shape) => [...frag].some((id) => (doc.adj.get(id) ?? []).some((bid) => {
    const b = doc.bonds.get(bid)!, p = doc.atoms.get(b.a1), q = doc.atoms.get(b.a2);
    return !!p && !!q && crosses(p, q, { x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 });
  }));
  return [...before].some(([k, was]) => {
    if (k[0] !== 's') return false;
    const old = was as Shape | null | undefined, now = doc.shapes.get(Number(k.slice(1)));
    return units(old) !== units(now) && [old, now].some((s) => !!s && at(s))
      || (units(old) !== units(now) && !!now && repeatGroups(doc).some((g) => g.label.id === now.id && g.inner.some((id) => frag.has(id))));
  });
}

export function refitNewman(doc: Doc, before: ReadonlyMap<string, unknown>): number[] {
  const stale: number[] = [];
  let bondsTouched = false;
  for (const k of before.keys()) if (k[0] === 'b') { bondsTouched = true; break; }
  // (a bracket or its label changed: the structure it is on may have more or fewer units)
  const bracketTouched = [...before].some(([k, was]) => k[0] === 's' && [was, doc.shapes.get(Number(k.slice(1)))].some((x) => !!x && typeof x === 'object' && (x as Shape).kind === 'bracket'));
  for (const s of [...doc.shapes.values()]) {
    let d = s.newman;
    if (!d?.link) continue;
    const link = d.link;
    // a mark with a piece deleted is the person's to keep or delete: it is no longer moved
    // (the rest of the edit still counts: the structure may have changed with it)
    if (d.mark && (d.mark.arrows.some((x) => !doc.arrows.has(x)) || d.mark.shapes.some((x) => !doc.shapes.has(x)))) {
      d = { ...d, mark: undefined };
      doc.updateShape(s.id, { newman: d });
    }
    if (!bondsTouched && !bracketTouched && !link.atoms.some((id) => before.has('a' + id)) && !before.has('a' + link.front) && !before.has('a' + link.back)) continue;
    const f = doc.atoms.get(link.front), b = doc.atoms.get(link.back);
    const joined = f && b && (doc.adj.get(f.id) ?? []).some((bid) => { const x = doc.bonds.get(bid); return !!x && (x.a1 === b.id || x.a2 === b.id) && x.order === 1; });
    if (!joined) { doc.updateShape(s.id, { newman: { ...d, link: undefined } }); continue; }
    if (d.mark && (Math.abs(d.mark.at[0] - f.x) + Math.abs(d.mark.at[1] - f.y) + Math.abs(d.mark.at[2] - b.x) + Math.abs(d.mark.at[3] - b.y) > 1e-6)) {
      const moved = d.mark.arrows.some((x) => before.has('r' + x)) || d.mark.shapes.some((x) => before.has('s' + x));
      // moved along with the structure: it is where it should be already
      const mark = moved ? { ...d.mark, at: [f.x, f.y, b.x, b.y] as [number, number, number, number] } : putMark(doc, d, d.mark.color);
      d = { ...d, mark };
      doc.updateShape(s.id, { newman: d });
    }
    // reported only when this change touched the projection's own structure: one still waiting
    // for its recalculation is not reported again by an edit elsewhere, which would fold the
    // recalculation into that unrelated step (coordinators #932)
    const frag = doc.fragmentOf(link.front);
    const touched = [...before.entries()].some(([k, was]) => {
      if (k[0] === 'a') return frag.has(Number(k.slice(1)));
      if (k[0] !== 'b') return false;
      const id = Number(k.slice(1));
      return [was, doc.bonds.get(id)].some((x) => !!x && typeof x === 'object' && 'a1' in x && 'a2' in x && (frag.has((x as { a1: number }).a1) || frag.has((x as { a2: number }).a2)));
    });
    if (!touched && !bracketTouched) continue;
    // a key saved by an earlier version can't say which way round a stereocenter was: when the rest
    // is the same, this edit's own before and after are compared, so opening an old file, or an edit
    // that changes nothing of the structure, never draws its projection again
    const saved = link.key ?? '';
    const old = !saved.startsWith(KEY_2) && structureKey(doc, frag, saved) === saved;
    const key = old ? structureKey(doc, frag, KEY_2, (id) => (before.get('a' + id) as Atom | null | undefined) ?? doc.atoms.get(id)) : saved;
    // (nor can it say how many units a numbered repeat group had: a bracket edited there draws it again)
    const same = structureKey(doc, frag, key) === key;
    if (same && !(old && bracketTouched && unitsChanged(doc, frag, before))) continue;
    // (its key is then no longer that of the structure as it is now, or the recalculation would find nothing to do)
    if (old) doc.updateShape(s.id, { newman: { ...d, link: { ...link, key: same ? `${key}|?` : key } } });
    stale.push(s.id);
  }
  return stale;
}

/**
 * A projection's numbers as a file keeps them: the bond by where its atoms are drawn (ids change
 * between files), its mark by its colour, found again by its lines on opening.
 */
export function newmanForFile(doc: Doc, d: NewmanData): NewmanData {
  const f = d.link && doc.atoms.get(d.link.front), b = d.link && doc.atoms.get(d.link.back);
  if (!d.link || !f || !b) { const { link: _l, mark: _m, ...rest } = d; return rest; }
  const at: [number, number, number, number] = [f.x, f.y, b.x, b.y];
  return { ...d, link: { atoms: [], front: -1, back: -1, key: '', at }, ...(d.mark ? { mark: { arrows: [], shapes: [], color: d.mark.color, at: d.mark.at, ...(d.mark.eye ? { eye: d.mark.eye } : {}) } } : {}) };
}

/** After opening a file: each projection finds its bond again where it was drawn, and its viewing mark by its lines; one that can't lets go. */
export function relinkNewman(doc: Doc): void {
  const near = (x: number, y: number) => {
    let best: number | null = null, bd = 0.75;
    for (const a of doc.atoms.values()) { const dd = Math.hypot(a.x - x, a.y - y); if (dd < bd) { bd = dd; best = a.id; } }
    return best;
  };
  for (const s of [...doc.shapes.values()]) {
    const d = s.newman;
    if (!d?.link?.at) continue;
    const [fx, fy, bx, by] = d.link.at;
    const f = near(fx, fy), b = near(bx, by);
    const joined = f !== null && b !== null && (doc.adj.get(f) ?? []).some((bid) => { const x = doc.bonds.get(bid); return !!x && (x.a1 === b || x.a2 === b); });
    if (!joined) { const { link: _l, mark: _m, ...rest } = d; doc.updateShape(s.id, { newman: rest }); continue; }
    const atoms = [...doc.fragmentOf(f!)];
    const link = { atoms, front: f!, back: b!, key: structureKey(doc, atoms) };
    let mark: NewmanData['mark'];
    if (d.mark) {
      // the mark as it would be drawn, matched line for line with what is on the page
      const tmp = new Doc();
      tmp.style = { ...doc.style };
      const [mfx, mfy, mbx, mby] = d.mark.at;
      let want: { arrows: number[]; shapes: number[] } = { arrows: [], shapes: [] };
      tmp.bulk(() => { want = drawEyeMark(tmp, { x: mfx, y: mfy }, { x: mbx, y: mby }, d.mark!.color, d.mark!.eye ?? 'plain'); });
      const close = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y) < 0.5;
      const arrows = want.arrows.map((id) => { const w = tmp.arrows.get(id)!; return [...doc.arrows.values()].find((a) => close(a.tail, w.tail) && close(a.head, w.head))?.id; });
      const shapes = want.shapes.map((id) => { const w = tmp.shapes.get(id)!; return [...doc.shapes.values()].find((x) => x.kind === w.kind && close({ x: x.x1, y: x.y1 }, { x: w.x1, y: w.y1 }) && close({ x: x.x2, y: x.y2 }, { x: w.x2, y: w.y2 }))?.id; });
      if (arrows.every((x) => x !== undefined) && shapes.every((x) => x !== undefined)) mark = { arrows: arrows as number[], shapes: shapes as number[], color: d.mark.color, at: d.mark.at, ...(d.mark.eye ? { eye: d.mark.eye } : {}) };
    }
    const { mark: _m, ...rest } = d;
    doc.updateShape(s.id, { newman: { ...rest, link, ...(mark ? { mark } : {}) } });
  }
}
