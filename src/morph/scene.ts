// SPDX-License-Identifier: MIT
// Reaction animation, ported to TypeScript from cdxmorph 1.47.0 by Ryan Shenvi (Shenvi Lab),
// https://github.com/rshenvi/cdxmorph, used with his permission. Copyright (c) 2026 Ryan Shenvi;
// the MIT licence text is in THIRD-PARTY-NOTICES.md. Changes for Chemweave: structures
// come from the app's own drawing (not a CDXML reader) and are drawn in its own style.
//
// One structure as the animation sees it: atoms (with the label each one shows, laid out as the
// drawing lays it out) and bonds, keyed by the drawing's atom and bond ids. Nothing here
// interprets chemistry; it is lines, text and a depth per element.

import { isWedge, type Atom, type Bond, type BondDisplay, type DoublePos, type Doc } from '../model';
import { ownInk, type Ink } from '../chem/label-ink';
import { labelSpec, type GlyphRun } from '../chem/labels';
import { kindIn } from './kind';
import { atomMargin, bondWidths, doubleBondGap, wedgeWidth } from '../style';
import { bondLayer } from '../chem/crossing';
import { depthFractions, depthShadePrefs, shadeLook, shadeStep } from '../render/depth-shade';
import { circledRingsThroughBond, ringDoubles } from '../chem/aromatic';
import { lineOffsets } from '../chem/double-bond-side';
import { asHybrid } from '../chem/hybrid';
import type { Rect, Vec } from '../geom';
import { carbonCharge } from '../render/carbon-charge';
import { piLooksOf, type PiLook } from '../chem/hapto';
import { FONT_STACK, measureText, type Renderer } from '../render/renderer';
import { hDotOver } from '../render/atom-marks';
import { colorChannels } from '../render/css-color';
import { radicalDotSpots, RADICAL_DOT } from '../render/radical-dots';

export type RGB = [number, number, number];

/** A piece of a label: one run of text, placed relative to its atom. */
export interface Glyph extends GlyphRun {
  /** Part of the glyph the bonds meet (the O of OMe), which stays put while the rest changes. */
  attach: boolean;
}

/** The font a label (or a charge) is set in, where it is not the drawing's label font set plain. */
export interface Face { font?: string; bold?: boolean }

export interface MLabel extends Face {
  /** The label as drawn, left to right (OH or HO), without its charge. */
  shown: string;
  /** The same label whichever way round it is drawn (HO and OH both "OH"). */
  canon: string;
  /** The element the bonds meet ("O" for OMe), or "" when it can't be told. */
  attach: string;
  glyphs: Glyph[];
  /** The room each run takes, relative to the atom, margin included. */
  boxes: Rect[];
  /** The letters on the atom, relative to it: bonds stop `margin` short of them. */
  ink: Ink[];
  margin: number;
  color: RGB;
  /** Where bonds touch and stop at a charge typed in the label (its glyph is one of the label's), as MCharge.sign. */
  sign?: MCharge['sign'];
}

export interface MCharge extends Face {
  /** Beside a label: where a bond touches the sign, and where one that does stops, relative to the atom. */
  sign?: { hit: Rect[]; cut: Rect[] };
  value: number;
  glyph: GlyphRun;
  color: RGB;
}

export interface MNode {
  key: string;
  atom: number;
  p: Vec;
  label: MLabel | null;
  charge: MCharge | null;
  /**
   * A radical's dots, as '•' glyphs placed relative to the atom (the animation draws no symbols),
   * each with `spot`: from the atom to the dot's middle (the glyph's own place is off it by the
   * glyph's half width and baseline).
   */
  dots?: (GlyphRun & { spot?: { x: number; y: number } })[];
  /** A ring-fusion H on a bare atom (H-Dot or H-Dash), its line width, and whether the dash goes over the atom. */
  hDot?: { kind: 'dot' | 'dash'; lw: number; over: boolean };
  color: RGB;
  /** Which drawn structure (fragment) it belongs to: its smallest atom id. */
  frag: string;
  /** ChemDraw's AtomID from the file, for mapping files shared with the Python cdxmorph. */
  num?: string;
  /** The element as its atomic number ("6"), with its isotope ("8^18"), or a group label ("group:…"), for pairing (atomKind in kind.ts). */
  el: string;
  /** For a group label, the element and mass of the atom its bonds meet ("8^18" for an ¹⁸OMe), so an isotope on a label is held to as on an atom. */
  at?: string;
  /** The atoms that a multicenter point (the middle of a ring on a metal) stands for. */
  multi?: string[];
  /** A 3-D position (a pose ChemDraw built from a crystal file): x and y are where it is drawn. */
  xyz?: [number, number, number];
  /** ChemDraw's own atom number on such a pose (AtomNumber), which survives a change of pose. */
  anum?: string;
}

/** The widths and distances one bond is drawn with (its own, where it has them), in points. */
export interface BondLook {
  line: number;
  bold: number;
  hash: number;
  /** Between the lines of a multiple bond. */
  gap: number;
  /** Full width of a wedge's wide end. */
  wedge: number;
  /** The bond length its waves are sized by. */
  len: number;
  /** The gap it keeps from the letters at its ends, and how far each end goes by that rather than by the label's own (0 to 1). */
  margin?: number;
  ownMargin?: [number, number];
}

/**
 * What a bond's main line is drawn as: a display, 'dashed' (the even dashes of a double bond's
 * dashed line) or 'cross' (the crossed lines of an either double bond).
 */
export type MainLook = BondDisplay | 'dashed' | 'cross';
/** What a double bond's second line is drawn as, where it isn't a plain line. */
export type SecondLook = 'dashed' | 'bold' | 'hash';

export interface MBond {
  key: string;
  id: number;
  b: string;
  e: string;
  /** 1, 2 (also aromatic 1.5 drawn as two lines), 3 or 4. */
  order: number;
  /** An aromatic bond: its second line is dashed. */
  aromatic: boolean;
  /**
   * Drawn as an aromatic (1.5) bond, dashed or in a ring with a circle (a circle ring's bonds are
   * order 1 here, drawn as single lines): no whole count of pairs, so no π bond made or broken.
   */
  delocal?: boolean;
  /**
   * Its order with the double bonds written out (1 or 2), where it is drawn delocalized and that is known: what tells a
   * benzene drawn with a circle or dashes from a cyclohexane, and makes it the same as one drawn with double bonds.
   */
  kekule?: number;
  display: BondDisplay;
  dpos: DoublePos;
  z: number;
  color: RGB;
  /** Stroke width of its main line. */
  w: number;
  /** Size relative to the drawing style. */
  s: number;
  /** Hashes, dashes, dots or waves along it, counted on the drawing at rest so a stretching bond keeps them (0: counted as it is drawn). */
  rungs: number;
  /** The rest is as the still drawing has it at rest; a bond without them is a plain one in the drawing's style. */
  look?: BondLook;
  main?: MainLook;
  second?: SecondLook;
  /** Which side its second line is on as drawn (as doubleSide), 0 for a centred pair. */
  side?: number;
  /** Which ends are at a bare atom with other bonds (the hashes stop short of those). */
  bare?: [boolean, boolean];
  /** Whether its second atom shows a label (a wavy wedge keeps clear of it). */
  farLabel?: boolean;
  /** A ligand bonded face on, drawn as a line to each of its atoms: those atoms, and the metal. */
  spokes?: { from: string; to: string[]; /** A wedge's narrow end is at the ligand's atoms, not the metal. */ narrowAtRing?: true };
}

export interface MStyle {
  lineWidth: number;
  boldWidth: number;
  marginWidth: number;
  hashSpacing: number;
  bondLength: number;
  /** Distance between the lines of a double bond. */
  gap: number;
  /** Full width of a wedge's wide end. */
  wedge: number;
  labelSize: number;
  /** CSS font list the labels are set in. */
  font: string;
}

export class MScene {
  nodes = new Map<string, MNode>();
  bonds = new Map<string, MBond>();
  /** Rings drawn with a circle inside, as atom keys in order round the ring. */
  circles: string[][] = [];
  /** Open ligands bonded to a metal as one (an allyl, a diene), drawn with an arc along them: atom keys in order. */
  arcs: string[][] = [];
  private nbrMemo: Map<string, string[]> | null = null;
  ringMemo = new Map<string, string[] | null>();
  /**
   * The numbers shown for every atom of the drawing, this scene's or not, so a message about an
   * atom outside it (a pairing naming an atom of the other structure) names it by its number too.
   */
  shown?: Map<number, string>;
  /** Atoms of structures that stand beside the ones the step uses (Plan.aside): they fade out, and are paired with nothing unless a pair chosen by hand names one. */
  aside?: Set<string>;

  constructor(public style: MStyle) {}

  /** An atom as the person sees it numbered (its key when it has no number). */
  nameOf(k: string): string {
    return this.nodes.get(k)?.num ?? this.shown?.get(Number(k)) ?? k;
  }

  /** Neighbours of every atom. */
  get nbr(): Map<string, string[]> {
    if (this.nbrMemo) return this.nbrMemo;
    const m = new Map<string, string[]>();
    for (const k of this.nodes.keys()) m.set(k, []);
    for (const b of this.bonds.values()) {
      if (!m.has(b.b) || !m.has(b.e)) continue;
      m.get(b.b)!.push(b.e);
      m.get(b.e)!.push(b.b);
    }
    return (this.nbrMemo = m);
  }

  /** The bond joining two atoms, if any. */
  bondBetween(u: string, v: string): string | undefined {
    return this.pairs().get(u < v ? u + '|' + v : v + '|' + u);
  }

  /**
   * Each bond by its two atoms ("u|v", the smaller key first), worked out once for the bonds as
   * they are (a lookup, not a pass over every bond: the atom maps ask for it in their innermost
   * loops; review F139). Made again if the bonds were replaced or their number changed since (a
   * bond changed in place, keeping the count, isn't seen: nothing does that to a scene).
   */
  private pairs(): Map<string, string> {
    const memo = this.pairMemo;
    if (memo && memo.of === this.bonds && memo.size === this.bonds.size) return memo.map;
    const map = new Map<string, string>();
    for (const b of this.bonds.values()) {
      const k = b.b < b.e ? b.b + '|' + b.e : b.e + '|' + b.b;
      // (the first bond found between two atoms, as a pass over the bonds would find it)
      if (!map.has(k)) map.set(k, b.key);
    }
    this.pairMemo = { of: this.bonds, size: this.bonds.size, map };
    return map;
  }
  private pairMemo: { of: Map<string, MBond>; size: number; map: Map<string, string> } | null = null;

  /** Positions of every atom as drawn. */
  positions(): Map<string, Vec> {
    const P = new Map<string, Vec>();
    for (const [k, n] of this.nodes) P.set(k, n.p);
    return P;
  }

  /** A copy moved by (dx, dy): labels travel with their atoms, so only positions change. */
  translated(dx: number, dy: number): MScene {
    const out = new MScene(this.style);
    out.shown = this.shown;
    for (const [k, n] of this.nodes) out.nodes.set(k, { ...n, p: { x: n.p.x + dx, y: n.p.y + dy } });
    out.bonds = this.bonds;
    out.circles = this.circles;
    out.arcs = this.arcs;
    return out;
  }

  /** Extent of the drawing: atoms and their labels. */
  extent(): Rect {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const n of this.nodes.values()) {
      x1 = Math.min(x1, n.p.x); y1 = Math.min(y1, n.p.y); x2 = Math.max(x2, n.p.x); y2 = Math.max(y2, n.p.y);
      for (const r of n.label?.boxes ?? []) {
        x1 = Math.min(x1, n.p.x + r.x1); y1 = Math.min(y1, n.p.y + r.y1); x2 = Math.max(x2, n.p.x + r.x2); y2 = Math.max(y2, n.p.y + r.y2);
      }
    }
    return { x1, y1, x2, y2 };
  }

  /** Only the atoms (and bonds among them) not in `drop`. */
  without(drop: Set<string>): MScene {
    const out = new MScene(this.style);
    out.shown = this.shown;
    for (const [k, n] of this.nodes) if (!drop.has(k)) out.nodes.set(k, n);
    for (const [k, b] of this.bonds) if (out.nodes.has(b.b) && out.nodes.has(b.e)) out.bonds.set(k, b);
    return out;
  }

  /** Only the atoms (and bonds among them) of one drawn fragment. */
  fragment(frag: string): MScene {
    const out = new MScene(this.style);
    out.shown = this.shown;
    for (const [k, n] of this.nodes) if (n.frag === frag) out.nodes.set(k, n);
    for (const [k, b] of this.bonds) if (out.nodes.has(b.b) && out.nodes.has(b.e)) out.bonds.set(k, b);
    return out;
  }
}

export function hexRgb(hex: string | undefined): RGB {
  if (!hex) return [0, 0, 0];
  const c = colorChannels(hex);
  return c ? [c[0] / 255, c[1] / 255, c[2] / 255] : [0, 0, 0];
}

export function styleOf(doc: Doc, font: string): MStyle {
  const st = doc.style;
  return {
    lineWidth: st.lineWidth, boldWidth: st.boldWidth, marginWidth: st.marginWidth, hashSpacing: st.hashSpacing,
    bondLength: st.bondLength, gap: doubleBondGap(st), wedge: wedgeWidth(st), labelSize: st.labelSize, font,
  };
}

const MAX_HASHES = 400;

/**
 * One structure of a drawing (the atoms in `atoms` and the bonds among them), with labels laid
 * out by the renderer exactly as the drawing shows them.
 */
export function sceneOf(doc: Doc, atoms: Iterable<number>, r: Renderer, nums?: Map<number, string>, anums?: Map<number, string>): MScene {
  r.useStyle(doc);
  const sc = new MScene(styleOf(doc, r.labelFontStack()));
  if (nums) sc.shown = nums;
  const ids = new Set(atoms);
  const frags = fragmentsOf(doc, ids);
  const back = depthShadePrefs.on ? depthFractions(doc) : null;
  for (const id of ids) {
    const a = doc.atoms.get(id);
    if (!a) continue;
    const n = nodeOf(doc, a, r, frags.get(id) ?? String(id), nums?.get(id));
    const an = anums?.get(id);
    if (an) n.anum = an;
    const deep = a.color ? undefined : back?.get(id);
    // (its letters, as the renderer shades them: the sign of its charge too; a bare carbon's charge, dots and H mark stay black)
    if (deep !== undefined && n.label) {
      n.label.color = hexRgb(shadeLook(shadeStep(deep)).color);
      // (not one circled beside it, which is a shape of its own)
      if (n.charge && !a.hideCharge) n.charge.color = n.label.color;
    }
    sc.nodes.set(String(id), n);
  }
  for (const b of doc.bonds.values()) {
    if (!ids.has(b.a1) || !ids.has(b.a2)) continue;
    const m = bondOf(doc, b, r), p = back?.get(b.a1), q = back?.get(b.a2);
    // (as the renderer shades them: not one with a color of its own)
    if (p !== undefined && q !== undefined && !b.color) {
      const shade = shadeLook(shadeStep((p + q) / 2));
      m.color = hexRgb(shade.color);
      m.w *= shade.width;
      if (m.look) m.look = { ...m.look, line: m.look.line * shade.width, bold: m.look.bold * shade.width };
    }
    sc.bonds.set(String(b.id), m);
  }
  // rings drawn with a circle
  const seen = new Set<string>();
  // (a ring bonded to a metal as one, drawn delocalized, is drawn with a circle too, and an allyl with an arc)
  for (const b of doc.bonds.values()) {
    if (!ids.has(b.a1) || !ids.has(b.a2)) continue;
    for (const look of delocalIn(doc, b)) {
      const list = look.kind === 'ring' ? look.ring : look.chain;
      const key = [...list].sort((x, y) => x - y).join(',');
      if (seen.has(key) || !list.every((id) => ids.has(id))) continue;
      seen.add(key);
      (look.kind === 'ring' ? sc.circles : sc.arcs).push(list.map(String));
    }
  }
  for (const b of doc.bonds.values()) {
    if (!b.circle || b.order !== 1.5 || !ids.has(b.a1) || !ids.has(b.a2)) continue;
    for (const ring of circledRingsThroughBond(doc, b.id)) {
      if (!ring.every((id) => ids.has(id))) continue;
      const key = [...ring].sort((x, y) => x - y).join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      sc.circles.push(ring.map(String));
    }
  }
  return sc;
}

/** Each atom's fragment: the smallest atom id of the atoms joined to it. */
function fragmentsOf(doc: Doc, ids: Set<number>): Map<number, string> {
  const out = new Map<number, string>();
  for (const id of ids) {
    if (out.has(id)) continue;
    const comp: number[] = [];
    const stack = [id];
    const seen = new Set([id]);
    while (stack.length) {
      const x = stack.pop()!;
      comp.push(x);
      for (const bid of doc.adj.get(x) ?? []) {
        const b = doc.bonds.get(bid)!;
        const y = b.a1 === x ? b.a2 : b.a1;
        if (ids.has(y) && !seen.has(y)) { seen.add(y); stack.push(y); }
      }
    }
    const name = String(Math.min(...comp));
    for (const x of comp) out.set(x, name);
  }
  return out;
}

const ELEMENT = /^[A-Z][a-z]?$/;
/** A radical's dot, as the animation writes it. */
const DOT = '\u2022';
/** The width of a '•' glyph's round dot, and the height of its middle above the baseline, in ems (the bullet of Liberation Sans, made to Arial's metrics). */
const DOT_WIDTH = 0.27, DOT_MIDDLE = 0.33;

function nodeOf(doc: Doc, a: Atom, r: Renderer, frag: string, num?: string): MNode {
  // a charge drawn as a separate circled sign (⊕, a radical-ion sign) is shown on the label here:
  // the animation draws no symbols, and the charge would otherwise vanish
  const circled = !!a.hideCharge && !!a.charge;
  const info = circled ? r.atomLayout(doc, { ...a, hideCharge: undefined }) : r.atomInfo(doc, a);
  const color = hexRgb(a.color);
  let label: MLabel | null = null;
  let charge: MCharge | null = null;
  /** The way out a charge beside a bare atom takes (its radical's dots keep clear of it). */
  let chargeWay: Vec | null = null;
  const lay = info.layout;
  // (its own font, and bold, as the renderer sets them)
  const stack = r.stackOf(a), bold = !!lay?.bold;
  const face: Face = { ...(stack !== r.labelFontStack() ? { font: stack } : {}), ...(bold ? { bold } : {}) };
  const width = (g: GlyphRun) => measureText(g.text, g.size, stack, [g.italic && 'italic', (bold || g.bold) && 'bold'].filter(Boolean).join(' '));
  const rel = (q: Rect): Rect => ({ x1: q.x1 - a.x, y1: q.y1 - a.y, x2: q.x2 - a.x, y2: q.y2 - a.y });
  if (lay) {
    const m = atomMargin(doc.style, a);
    const runs = lay.runs.filter((_, i) => i !== lay.charge);
    const boxes = lay.boxes.filter((_, i) => i !== lay.charge).map((b) => ({ x1: b.x1 - m, y1: b.y1 - m, x2: b.x2 + m, y2: b.y2 + m }));
    const ink = ownInk(lay, m);
    // the glyph the bonds meet sits on the atom: the run across x = 0 on the label's own line
    const main = runs.length ? runs[0].dy : 0;
    let at = runs.findIndex((g) => Math.abs(g.dy - main) < 0.01 && g.dx <= 0.01 && g.dx + width(g) >= -0.01);
    if (at < 0) at = 0;
    const glyphs = runs.map((g, i) => ({ ...g, attach: i === at }));
    const shown = runs.map((g) => g.text).join('');
    const spec = labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(a.id), doc.degree(a.id), false, !!a.showCarbon);
    const canon = spec ? spec.tokens.map((t) => t.text + (t.count > 1 ? t.count : '')).join('') + (spec.hCount ? 'H' + (spec.hCount > 1 ? spec.hCount : '') : '') : shown;
    const head = spec?.tokens[0]?.text ?? '';
    label = { shown, canon, attach: ELEMENT.test(head) ? head : '', glyphs, boxes, ink, margin: m, color, ...face };
    const sign = info.charge && { hit: info.charge.hit.map(rel), cut: info.charge.cut.map(rel) };
    if (lay.charge !== undefined) charge = { value: a.charge, glyph: { ...lay.runs[lay.charge] }, color, ...face, ...(sign ? { sign } : {}) };
    else if (sign) label.sign = sign;
  } else if (a.charge) {
    // a charge beside a bare carbon, placed as the renderer places it
    const c = carbonCharge(doc, a), away = Math.hypot(c.at.x - a.x, c.at.y - a.y) || 1;
    chargeWay = { x: (c.at.x - a.x) / away, y: (c.at.y - a.y) / away };
    charge = {
      value: a.charge, color, ...(FONT_STACK !== r.labelFontStack() ? { font: FONT_STACK } : {}),
      glyph: { text: c.text, dx: c.at.x - a.x - measureText(c.text, c.size) / 2, dy: c.at.y - a.y + c.size * 0.35, size: c.size },
    };
  }
  // a radical-ion sign (•+, •−) keeps its dot in front of the sign: a sign that starts where a label
  // ends (at or past the right edge of the label's letters) has the dot start there and follows it
  // (moved back by the dot, the dot would sit in the label's last letter); anywhere else (beside a
  // bare atom) the sign stays where it is and the dot goes before it
  // (the label's end on its own line, the one the bonds meet: an H stacked above or below it, wider than
  // the head element, doesn't count, as the sign beside the head starts at the head's end: R₂PH•+)
  if (charge && circled && a.radical === 'doublet') {
    const g = charge.glyph;
    const head = label?.glyphs.find((x) => x.attach) ?? label?.glyphs[0];
    const line = label?.glyphs.filter((x) => head && Math.abs(x.dy - head.dy) < 0.6 * Math.max(x.size, head.size)) ?? [];
    const labelEnd = line.length ? Math.max(...line.map((x) => x.dx + width(x))) : Infinity;
    charge.glyph = { ...g, text: DOT + g.text, dx: g.dx >= labelEnd - 0.01 ? g.dx : g.dx - r.measure(DOT, g.size) };
  }
  const kind = kindIn(doc, a);
  const out: MNode = { key: String(a.id), atom: a.id, p: { x: a.x, y: a.y }, label, charge, color, frag, num, el: kind.key, ...(a.multi ? { multi: a.multi.map(String) } : {}) };
  // a radical's dots where the still drawing puts them (a dot drawn by hand is a symbol, which the
  // animation doesn't draw, so the dots go in anyway; a radical-ion sign's dot is on its charge)
  if (a.radical && !(circled && a.radical === 'doublet' && charge)) {
    // (a '•' at the size whose dot is as wide as the still drawing's, 2 × RADICAL_DOT, centered on its spot;
    // beside a charged bare atom the dot keeps off the charge's side, so it doesn't sit on the sign)
    const size = doc.style.labelSize * (a.s ?? 1), ds = (2 * RADICAL_DOT) / DOT_WIDTH, w = r.measure(DOT, ds);
    const dots = radicalDotSpots(doc, a, lay?.boxes ?? [], size, false, chargeWay ? [chargeWay] : []).map((p) => ({ text: DOT, dx: p.x - a.x - w / 2, dy: p.y - a.y + ds * DOT_MIDDLE, size: ds, spot: { x: p.x - a.x, y: p.y - a.y } }));
    if (dots.length) out.dots = dots;
  }
  // (Show C and its H writes that hydrogen, which the mark stands for: the still drawing holds the
  // mark and draws no dot, and the animation follows it, renderer.ts drawAtom)
  if (a.hDot && !a.showCarbon && !lay) out.hDot = { kind: a.hDot === 'dot' ? 'dot' : 'dash', lw: doc.style.lineWidth * (a.s ?? 1), over: hDotOver(doc, a) };
  if (kind.attach) out.at = kind.attach;
  if (a.xyz) out.xyz = a.xyz;
  return out;
}

/** The rings and open chains, each bonded to a metal as one, that a bond is drawn delocalized in (none for any other bond). */
function delocalIn(doc: Doc, b: Bond): PiLook[] {
  return b.display === 'solid' && (b.order === 1 || b.order === 2 || (b.order === 1.5 && !b.circle)) ? piLooksOf(doc, b) : [];
}

/** What the renderer draws a bond's main line as (Renderer.bondPaths), by its order. */
function mainLook(b: Bond, order: number): MainLook {
  const d = b.display;
  if (b.order === 1.5 && b.circle) return d === 'bold' ? d : 'solid';
  if (d === 'dative') return d;
  if (order === 4) return 'solid';
  if (order === 3) return d === 'bold' ? d : 'solid';
  if (order !== 2) return d;
  if (d === 'dash') return 'dashed';
  if (d === 'wavy') return b.order === 2 ? 'cross' : 'solid';
  return ['wedge', 'hashWedge', 'hash', 'bold', 'hollowWedge', 'wavyWedge'].includes(d) ? d : 'solid';
}

/**
 * How many hashes, dashes, dots or waves the renderer draws along a bond of length L (0 where it
 * draws none). `bare`: which ends are at a bare atom with other bonds; `label`: its far end has one.
 */
export function marksAlong(main: MainLook, L: number, k: BondLook, bare: readonly [boolean, boolean], label: boolean): number {
  const cap = (n: number, least: number) => Math.min(MAX_HASHES, Math.max(least, n || 0));
  switch (main) {
    case 'hash':
    case 'hashWedge': return cap(Math.floor((L - (bare[0] ? Math.min(k.hash, L / 3) : 0) - (bare[1] ? Math.min(k.hash, L / 3) : 0) - k.line) / k.hash) + 1, 2);
    case 'dash': return cap(Math.floor(L / (2.5 * k.hash)) + 1, 1);
    case 'ionic': return cap(Math.floor(L / (2.5 * k.hash)) + 1, 2);
    case 'hydrogen': return cap(Math.floor(L / (3 * k.line)) + 1, 2);
    case 'wavy': return cap(Math.round(L / (k.len * 0.11)), 2);
    case 'wavyWedge': return cap(Math.round((label ? L - Math.min(k.wedge / 2 + k.line, L * 0.3) : L) / (k.len * 0.075)), 3);
    default: return 0;
  }
}

/** The order of a bond drawn delocalized when its double bonds are written out: the ring system's own pattern, or the order kept under the look (a hybrid's, or a ring's on a metal). */
function writtenOrder(doc: Doc, b: Bond): number | undefined {
  if (b.order !== 1.5) return b.order;
  const doubles = ringDoubles(doc, b.id);
  return doubles ? (doubles.has(b.id) ? 2 : 1) : undefined;
}

function bondOf(doc: Doc, b: Bond, r: Renderer): MBond {
  const kekule = writtenOrder(doc, b);
  // (an orbital's lobes aren't animated: the π bonds they stood for are drawn)
  const hidden = !!b.sigma;
  b = asHybrid(b);
  const st = doc.style, w = bondWidths(st, b);
  const own = { ...st, boldWidth: w.boldWidth, bondLength: w.bondLength, bondSpacing: w.bondSpacing };
  const look: BondLook = { line: w.lineWidth, bold: w.boldWidth, hash: w.hashSpacing, gap: doubleBondGap(own), wedge: wedgeWidth(own), len: w.bondLength };
  const ringed = delocalIn(doc, b).length > 0;
  // (a dative bond is one arrow whatever its order; an aromatic bond with a circle, or drawn as one line, is one line)
  const one = b.display === 'dative' || ringed || (b.order === 1.5 && (!!b.circle || !!b.plain));
  const order = one ? 1 : b.order === 1.5 ? 2 : b.order;
  // (an either double bond is two crossed lines, whichever side its second line was on)
  const side = order === 2 && !(b.order === 2 && b.display === 'wavy') ? (hidden ? Math.sign(lineOffsets(doc, { ...b, sigma: undefined }, doc.atoms.get(b.a1)!, 1)?.reduce((t, v) => t + v, 0) ?? 1) : r.doubleSide(doc, b)) : order === 3 && b.line2 === 'dash' ? (b.dpos === 'right' ? 1 : -1) : 0;
  const main = ringed ? 'solid' : mainLook(b, order);
  const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
  // (as the drawing has it: an atom's own margin comes first)
  // (and a line to each atom of a ligand goes by the labels' own)
  if (b.marginWidth !== undefined && !b.spokes && (p.marginWidth === undefined || q.marginWidth === undefined)) Object.assign(look, { margin: b.marginWidth, ownMargin: [p, q].map((a) => (a.marginWidth === undefined ? 1 : 0)) });
  const label = (a: Atom) => r.atomInfo(doc, a).boxes.length > 0;
  const bare: [boolean, boolean] = [doc.degree(p.id) > 1 && !label(p), doc.degree(q.id) > 1 && !label(q)];
  const farLabel = label(q);
  let rungs = 0;
  // (a centred pair's hashed line runs on to meet the bonds beside it, so its hashes are counted as it is drawn)
  if (order !== 2 || side) {
    const [s, e] = r.bondEnds(doc, p, q);
    rungs = marksAlong(main, Math.hypot(e.x - s.x, e.y - s.y), look, bare, farLabel);
  }
  const aromatic = b.order === 1.5 && !one;
  const second: SecondLook | undefined = (order !== 2 && !(order === 3 && b.line2 === 'dash')) || main === 'cross' ? undefined : aromatic || b.line2 === 'dash' ? 'dashed' : b.line2;
  const multi = b.spokes ? (q.multi ? q : p.multi ? p : null) : null;
  return {
    key: String(b.id), id: b.id, b: String(b.a1), e: String(b.a2),
    order, aromatic,
    ...(b.order === 1.5 || ringed ? { delocal: true, ...(kekule !== undefined && b.display !== 'dative' ? { kekule } : {}) } : {}),
    display: b.display, dpos: b.dpos,
    // (lines to each atom of a ligand pass behind the other bonds, as the still drawing has them)
    z: multi ? b.z ?? -b.id : bondLayer(b), color: hexRgb(b.color),
    w: main === 'bold' ? look.bold : look.line, s: b.s ?? 1, rungs,
    look, main, side, bare, farLabel, ...(second ? { second } : {}),
    ...(multi ? { spokes: { from: String(multi === q ? p.id : q.id), to: multi.multi!.map(String), ...(multi === p && isWedge(b.display) ? { narrowAtRing: true } : {}) } } : {}),
  };
}

/**
 * A bond's order for comparing structures, not for drawing them: with the double bonds written out where it is drawn
 * delocalized, so a ring counts the same with a circle, with dashes or with double bonds. 0 for two atoms not bonded.
 */
export function orderOf(sc: MScene, u: string, v: string): number {
  const b = sc.bonds.get(sc.bondBetween(u, v) ?? '');
  return b ? b.kekule ?? b.order : 0;
}

/**
 * Whether the bond p–q of A has the order of r–s in B. A delocalized bond has no order of its own (either way of writing
 * its double bonds would do), so it is alike any bond between two atoms that have a double bond where its own two do.
 */
export function sameOrder(A: MScene, p: string, q: string, B: MScene, r: string, s: string): boolean {
  const ka = A.bondBetween(p, q) ?? '', kb = B.bondBetween(r, s) ?? '';
  const a = A.bonds.get(ka), b = B.bonds.get(kb);
  if (!a || !b) return a === b;
  // (a benzene ring drawn with its double bonds in the other places is the same ring, so its bonds
  // are alike whichever of the two a side is drawn with)
  if (!a.delocal && !b.delocal) return a.order === b.order || (kekuleRing(A, ka) && kekuleRing(B, kb));
  const double = (sc: MScene, k: string) => sc.nbr.get(k)!.some((n) => orderOf(sc, k, n) > 1);
  return double(A, p) === double(B, r) && double(A, q) === double(B, s);
}

/** A bond's widths: its own, or the drawing's at its size. */
export function lookOf(sc: MScene, b: MBond): BondLook {
  if (b.look) return b.look;
  const st = sc.style, k = b.s || 1;
  return { line: st.lineWidth * k, bold: st.boldWidth * k, hash: st.hashSpacing * k, gap: st.gap * k, wedge: st.wedge * k, len: st.bondLength * k };
}

// ------------------------------------------------------------------ rings

/** Smallest ring through a bond, as atom keys, or null (memoised: topology never changes). */
export function ringThrough(sc: MScene, bid: string): string[] | null {
  if (sc.ringMemo.has(bid)) return sc.ringMemo.get(bid)!;
  const b = sc.bonds.get(bid)!;
  const nbr = sc.nbr;
  const u = b.b, v = b.e;
  const prev = new Map<string, string | null>([[u, null]]);
  const queue = [u];
  let found: string[] | null = null;
  while (queue.length && !found) {
    const x = queue.shift()!;
    for (const y of nbr.get(x) ?? []) {
      if (x === u && y === v) continue;
      if (prev.has(y)) continue;
      prev.set(y, x);
      if (y === v) {
        const path: string[] = [];
        let cur: string | null = v;
        while (cur !== null) { path.push(cur); cur = prev.get(cur) ?? null; }
        found = path;
        break;
      }
      queue.push(y);
    }
  }
  sc.ringMemo.set(bid, found);
  return found;
}

const MOST_RING_STEPS = 200_000;

/** Every ring through a bond of at most `limit` atoms besides its last one. */
export function ringsThrough(sc: MScene, bid: string, limit = 7): string[][] {
  const b = sc.bonds.get(bid)!;
  const nbr = sc.nbr;
  const u = b.b, v = b.e;
  const out: string[][] = [];
  const path = [u];
  // (atoms all bonded to one another have millions of rings: past this many steps, only the smaller ones are looked for)
  let steps = 0;
  const walk = (x: string) => {
    if (path.length > limit) return;
    for (const y of nbr.get(x) ?? []) {
      if (++steps > MOST_RING_STEPS) return;
      if (y === v && x !== u) out.push([...path, v]);
      else if (!path.includes(y) && y !== v) { path.push(y); walk(y); path.pop(); }
    }
  };
  walk(u);
  return steps > MOST_RING_STEPS && limit > 3 ? ringsThrough(sc, bid, limit - 1) : out;
}

/** Do the bond orders alternate single/double all round this ring? */
export function alternating(sc: MScene, ring: string[]): boolean {
  if (ring.length % 2) return false;
  const ords: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const k = sc.bondBetween(ring[i], ring[(i + 1) % ring.length]);
    if (k === undefined) return false;
    ords.push(sc.bonds.get(k)!.order);
  }
  return ords.every((o) => o === 1 || o === 2) && ords.includes(1) && ords.includes(2) && !ords.some((o, i) => o === ords[(i + 1) % ords.length]);
}

/** The rings of one size on one bond past which no larger one is looked for: no molecule has so many. */
const MOST_RINGS = 60;
/** The most atoms in a ring a double bond's inner line goes by. */
const MOST_RING = 8;

const dringMemo = new WeakMap<MScene, Map<string, string[] | null>>();

/**
 * The ring a double bond's inner line belongs inside: the smallest ring whose orders alternate
 * all the way round (the benzene, not the smaller ring fused to it), else the smallest ring.
 */
export function doubleRing(sc: MScene, bid: string): string[] | null {
  let memo = dringMemo.get(sc);
  if (!memo) dringMemo.set(sc, (memo = new Map()));
  if (memo.has(bid)) return memo.get(bid)!;
  // (small rings first, so that among atoms all bonded to one another the thousands of larger ones aren't looked for)
  let smallest: string[] | undefined, best: string[] | null = null;
  // (a bond in no ring that small, one of hundreds on such atoms, isn't followed through all of theirs)
  const least = ringThrough(sc, bid)?.length ?? Infinity;
  for (let size = least; size <= MOST_RING && !best; size++) {
    const rings = ringsThrough(sc, bid, size - 1).filter((r) => r.length === size);
    smallest ??= rings[0];
    best = rings.find((r) => alternating(sc, r)) ?? null;
    if (smallest && !best && size < 6 && rings.length > MOST_RINGS) break;
  }
  best ??= smallest ?? null;
  memo.set(bid, best);
  return best;
}

const kekuleMemo = new WeakMap<MScene, Map<string, boolean>>();

/**
 * Whether this bond is in a benzene or pyridine ring drawn with its double bonds written out: six
 * uncharged carbons or nitrogens whose orders alternate all the way round. Which places those double
 * bonds are in is a choice of drawing and not of structure, so the two ways of drawing such a ring
 * are alike where structures are compared (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed.,
 * ch. 7). A ring drawn with a circle or with 1½ bonds is `delocal` instead. A ring fused to another
 * is left out where the drawing leaves one of the two without bonds that alternate (naphthalene
 * drawn with no double bond on the bond they share).
 */
export function kekuleRing(sc: MScene, bid: string): boolean {
  let memo = kekuleMemo.get(sc);
  if (!memo) kekuleMemo.set(sc, (memo = new Map()));
  const known = memo.get(bid);
  if (known !== undefined) return known;
  const b = sc.bonds.get(bid);
  // (a neutral nitrogen in such a ring is a pyridine's: it has one double bond and no hydrogen,
  // so its two drawings are alike as benzene's are; a charged one, or a pyrrole's, never alternates all the way round)
  const ringAtom = (k: string) => { const n = sc.nodes.get(k); return !!n && /^[67](?!\d)/.test(n.el) && !n.charge?.value; };
  const ring = b && !b.delocal && !b.aromatic && (b.order === 1 || b.order === 2) ? doubleRing(sc, bid) : null;
  const out = !!ring && ring.length === 6 && ring.every(ringAtom) && alternating(sc, ring);
  memo.set(bid, out);
  return out;
}

/** How far, on balance, atoms lie to a bond's +1 side (as doubleSide has it: right of p0→p1 on screen), or below 0 to the other. */
function lean(keys: string[], p0: Vec, p1: Vec, at: (k: string) => Vec | undefined): number {
  const dx = p1.x - p0.x, dy = p1.y - p0.y, L = Math.hypot(dx, dy);
  if (L < 1e-9) return 0;
  let s = 0;
  for (const k of keys) { const q = at(k); if (q) s += ((q.y - p0.y) * dx - (q.x - p0.x) * dy) / L; }
  return Math.abs(s) > 1e-6 ? s : 0;
}

const sideRefMemo = new WeakMap<MScene, Map<string, string[] | null>>();

/** The atoms a double bond's second line is drawn towards: the smallest ring on that side, or else the neighbours there. */
function sideRef(sc: MScene, bid: string): string[] | null {
  let memo = sideRefMemo.get(sc);
  if (!memo) sideRefMemo.set(sc, (memo = new Map()));
  const got = memo.get(bid);
  if (got !== undefined) return got;
  const b = sc.bonds.get(bid)!, p0 = sc.nodes.get(b.b)!.p, p1 = sc.nodes.get(b.e)!.p;
  const at = (k: string) => sc.nodes.get(k)?.p;
  const there = (ks: string[]) => lean(ks, p0, p1, at) * (b.side ?? 0) > 0;
  // (small rings first, as in doubleRing)
  let ref: string[] | null = null;
  for (let size = 3, many = false; size <= MOST_RING && !ref && !many; size++) {
    const rings = ringsThrough(sc, bid, size - 1).filter((r) => r.length === size);
    ref = rings.find(there) ?? null;
    many = rings.length > MOST_RINGS;
  }
  if (!ref) {
    const near = [...sc.nbr.get(b.b)!.filter((k) => k !== b.e), ...sc.nbr.get(b.e)!.filter((k) => k !== b.b)];
    const on = near.filter((k) => there([k]));
    ref = on.length ? on : near.length ? near : null;
  }
  memo.set(bid, ref);
  return ref;
}

/**
 * Which side of a double bond its second line goes: +1 or −1 along the bond's left normal
 * (perp of begin→end), or 0 for a pair centred on the bond. A side chosen by hand is kept;
 * otherwise inside the ring, else towards the side with more substituents, and centred when an
 * end has nothing else on it (C=O), as the still drawing does.
 */
export function doubleSide(sc: MScene, bid: string, P: Map<string, Vec>): number {
  const b = sc.bonds.get(bid)!;
  const p0 = P.get(b.b)!, p1 = P.get(b.e)!;
  const dx = p1.x - p0.x, dy = p1.y - p0.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-9) return 0;
  const n = { x: -dy / L, y: dx / L };
  // the side the drawing has it on, kept with the atoms it is towards as they move
  if (b.side === 0) return 0;
  if (b.dpos === 'right') return 1;
  if (b.dpos === 'left') return -1;
  if (b.dpos === 'center') return 0;
  if (b.side !== undefined) {
    const ref = sideRef(sc, bid);
    const rest = ref ? lean(ref, sc.nodes.get(b.b)!.p, sc.nodes.get(b.e)!.p, (k) => sc.nodes.get(k)?.p) : 0;
    const now = rest ? lean(ref!, p0, p1, (k) => P.get(k)) : 0;
    return now && now * rest < 0 ? -b.side : b.side;
  }
  const ring = doubleRing(sc, bid);
  if (ring) {
    let cx = 0, cy = 0, k = 0;
    for (const id of ring) { const q = P.get(id); if (q) { cx += q.x; cy += q.y; k++; } }
    if (k >= 3) {
      const s = (cx / k - p0.x) * n.x + (cy / k - p0.y) * n.y;
      if (Math.abs(s) > 1e-9) return s > 0 ? 1 : -1;
    }
  }
  const nbr = sc.nbr;
  const n1 = (nbr.get(b.b) ?? []).filter((x) => x !== b.e);
  const n2 = (nbr.get(b.e) ?? []).filter((x) => x !== b.b);
  if (!n1.length || !n2.length) {
    // a terminal end: centred, unless it is a bare CH=CH2 with one substituent to lean towards
    const others = [...n1, ...n2];
    const lab1 = sc.nodes.get(b.b)?.label, lab2 = sc.nodes.get(b.e)?.label;
    if (lab1 || lab2 || others.length !== 1) return 0;
    const o = P.get(others[0])!;
    return (o.x - p0.x) * n.x + (o.y - p0.y) * n.y >= 0 ? 1 : -1;
  }
  let s = 0;
  for (const [id, list] of [[b.b, n1], [b.e, n2]] as const) {
    const at = P.get(id)!;
    for (const m of list) { const q = P.get(m)!; s += Math.sign((q.x - at.x) * n.x + (q.y - at.y) * n.y); }
  }
  return s === 0 ? 1 : Math.sign(s);
}
