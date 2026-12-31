// The Whole Scheme style of Animate Reaction: every structure, arrow and condition stays on screen
// where it is drawn, and each step in turn shows the bonds it breaks (red, fading) and the bonds
// it forms (green), then settles back to the scheme as drawn.
//
// Electrons are counted as curved arrows count them (IUPAC, "electron pushing" and "curly arrows",
// Pure Appl. Chem. 2022, 94, 353): an arrow moves one pair, from a lone pair, a σ bond or a π bond.
// A double bond that becomes a single bond has lost its π pair only: its σ bond is still there, so
// only its second line is marked as breaking. In the same way a single bond that becomes double has
// gained one π bond, and only the new line is marked as forming. A whole bond is marked only when
// the bond itself (its σ bond) goes or comes.

import { arrowDrawn, figureHeld } from '../editor/frames';
import { Doc, type Shape } from '../model';
import { orbitalPartsOf } from '../chem/orbitals';
import { shapeBox } from '../objects';
import { distToSegment, type Rect } from '../geom';
import type { Renderer } from '../render/renderer';
import { colorChannels } from '../render/css-color';
import { plainMeasure } from '../chem/reaction';
import { elementNumber } from '../chem/elements';
import { drawnFormulas } from '../text/chemtext';
import { plainText } from '../richtext';
import { standsBeside, usedAtoms } from './mapping';
import { gifRate, timeline, type Plan, type Step, type Timing } from './clip';

/** A bond a step changes: `lines` 0 for the whole bond (its σ bond goes or comes), else how many π bonds. */
export interface BondChange { id: number; lines: number }

/** The bonds of the drawing that one step breaks (in its starting materials) and forms (in its products). */
export interface BondChanges { breaking: BondChange[]; forming: BondChange[] }

/**
 * Whole bond orders: an aromatic (1.5) bond is no count of pairs. (The scene draws an aromatic
 * bond as two lines, order 2 with its `aromatic` flag, and a circle ring's bonds as order 1 with
 * `delocal`, so the flags are what say so; review F653.)
 */
const pairs = (b: { order: number; aromatic?: boolean; delocal?: boolean } | undefined) => (b && !b.aromatic && !b.delocal && Number.isInteger(b.order) ? b.order : null);

/** `brought`: atoms that come in with the step as a new reagent (Plan.brought), whose own bonds it doesn't form. */
export function bondChanges(s: Step, brought: readonly number[] = []): BondChanges {
  const breaking: BondChange[] = [], forming: BondChange[] = [];
  if (s.kind === 'turn' || s.kind === 'next') return { breaking, forming };
  const carried = new Map<string, string>(s.map.bmap);
  for (const [k, sh] of s.map.shifts) carried.set(k, sh.tgt);
  const back = new Map([...carried].map(([a, b]) => [b, a]));
  // ring bonds that only change Kekulé form are the same aromatic ring drawn the other way
  const kek = s.opt.kekule?.[0] ?? new Set<string>();
  // (a by-product of the step before, on screen beside what this one uses, keeps its bonds)
  const beside = standsBeside(s.A, usedAtoms(s.A, s.map));
  // (structures too large to be paired automatically: what an atom with no partner becomes isn't known, so its bonds are neither broken nor made)
  const large = !!s.map.large, paired = new Set(s.map.nmap.values());
  for (const [k, b] of s.A.bonds) {
    if (beside.has(b.b) || large && !(s.map.nmap.has(b.b) && s.map.nmap.has(b.e))) continue;
    const to = carried.get(k);
    if (to === undefined) { breaking.push({ id: Number(k), lines: 0 }); continue; }
    if (kek.has(k)) continue;
    const was = pairs(b), now = pairs(s.B.bonds.get(to) ?? { order: 0 });
    if (was !== null && now !== null && now < was) breaking.push({ id: Number(k), lines: was - now });
  }
  const came = new Set(brought.map(String));
  for (const [k, b] of s.B.bonds) {
    // (a reagent's bonds were there before it: they only come on screen with this step)
    if (came.has(b.b) && came.has(b.e) || large && !(paired.has(b.b) && paired.has(b.e))) continue;
    const from = back.get(k);
    if (from === undefined) { forming.push({ id: Number(k), lines: 0 }); continue; }
    if (kek.has(from)) continue;
    const was = pairs(s.A.bonds.get(from) ?? { order: 0 }), now = pairs(b);
    if (was !== null && now !== null && now > was) forming.push({ id: Number(k), lines: now - was });
  }
  const real = (c: BondChange) => Number.isFinite(c.id);
  return { breaking: breaking.filter(real), forming: forming.filter(real) };
}

/**
 * The atoms of the structures a step ends on that nothing in its starting materials became, when
 * something did become the others: in A → B + C → D on one row, C is as near the first arrow's
 * products as the second's starting materials, and is the new reagent for the second. `byProduct`: whether
 * a structure (its atoms) is one this step makes from something the pairing doesn't hold, a reagent
 * drawn over its arrow: a by-product, which did not come in.
 */
export function cameIn(s: Step, byProduct: (atoms: number[]) => boolean = () => false): number[] {
  if (s.kind === 'turn' || s.kind === 'next') return [];
  const made = new Set(s.map.nmap.values());
  const beside = new Map<string, string[]>([...s.B.nodes.keys()].map((k) => [k, []]));
  for (const b of s.B.bonds.values()) { beside.get(b.b)?.push(b.e); beside.get(b.e)?.push(b.b); }
  const seen = new Set<string>(), out: number[] = [];
  let any = false;
  for (const from of beside.keys()) {
    if (seen.has(from)) continue;
    const one = [from];
    seen.add(from);
    for (let i = 0; i < one.length; i++) for (const n of beside.get(one[i])!) if (!seen.has(n)) { seen.add(n); one.push(n); }
    if (one.some((k) => made.has(k))) any = true;
    else if (!byProduct(one.map(Number))) for (const k of one) out.push(Number(k));
  }
  return any ? out : [];
}

/** The elements of a typed formula, by atomic number, with how many of each: (COCl)2 has two of each in its brackets. */
function typedElements(formula: string): [number, number][] {
  const out: [number, number][] = [];
  const count = (part: string, times: number) => { for (const [, sym, n] of part.matchAll(/([A-Z][a-z]?)(\d{0,3})/g)) { const z = elementNumber(sym); if (z) out.push([z, times * Number(n || 1)]); } };
  count(formula.replace(/\(([^()]*)\)(\d{0,3})/g, (_, inner: string, n: string) => { count(inner, Number(n || 1)); return ' '; }), 1);
  return out;
}

/**
 * The elements drawn or typed as a formula (SOCl2) over or under each arrow of a plan, each as often as it is there: a reagent
 * there takes no part in the step's pairing, but what it leaves behind is made by the step.
 */
function overArrows(doc: Doc, plan: Plan): Map<number, number>[] {
  const out = plan.arrows.map(() => new Map<number, number>());
  const add = (at: { x: number; y: number }, z: number, n: number) => {
    // (the arrow it is nearest to)
    let near = -1, best = Infinity;
    plan.arrows.forEach((r, i) => {
      const arrow = r === null ? undefined : doc.arrows.get(r);
      if (!arrow) return;
      const d = distToSegment(at, arrow.tail, arrow.head);
      if (d < best) { best = d; near = i; }
    });
    if (near >= 0) out[near].set(z, (out[near].get(z) ?? 0) + n);
  };
  for (const id of plan.still ?? []) { const a = doc.atoms.get(id); if (a) add(a, a.z, 1); }
  for (const id of plan.texts ?? []) {
    const c = doc.captions.get(id);
    if (c) for (const { text } of drawnFormulas(plainText(c.runs).slice(0, 500))) for (const [z, n] of typedElements(text)) add(c, z, n);
  }
  return out;
}

/** The atoms each step brings in as a new reagent, whose own bonds it doesn't form: those a plan says (Plan.brought), and those of the structures it ends on that the next reaction uses. */
export function newReagents(doc: Doc, plan: Plan, steps: readonly Step[]): number[][] {
  // (only where the structures this step ends on go on into another reaction. One which that reaction takes
  // nothing from, and whose atoms a reagent drawn over this step's arrow and the starting atoms no product has
  // can account for, is this step's by-product: the SO₂ of a chlorination of an alcohol with SOCl₂)
  const over = overArrows(doc, plan);
  const byProduct = (i: number) => (atoms: number[]): boolean => {
    if (atoms.some((a) => steps[i + 1].map.nmap.has(String(a)))) return false;
    if (!over[i].size) return false;
    const left = new Map(over[i]), beside = standsBeside(steps[i].A, usedAtoms(steps[i].A, steps[i].map)), z = (a: number) => doc.atoms.get(a)?.z ?? -1;
    for (const k of steps[i].A.nodes.keys()) if (!steps[i].map.nmap.has(k) && !beside.has(k)) left.set(z(Number(k)), (left.get(z(Number(k))) ?? 0) + 1);
    return atoms.every((a) => { const n = left.get(z(a)) ?? 0; left.set(z(a), n - 1); return n > 0; });
  };
  return steps.map((s, i) => [...(plan.brought?.[i] ?? []), ...(plan.kinds[i + 1] === 'morph' && steps[i + 1] ? cameIn(s, byProduct(i)) : [])]);
}

type RGB = [number, number, number];
/** The colours bonds breaking and forming are shown in, unless chosen otherwise. */
export const DEFAULT_CHANGE_COLORS = { breaking: '#d62828', forming: '#1e9e4a' };
export interface ChangeColors { breaking: string; forming: string }
const BLACK: RGB = [0, 0, 0];
/** A bond's own color as the drawing has it (black when it has none), and how opaque it is. */
function ownRgb(c: string | undefined): { rgb: RGB; alpha: number } {
  const k = colorChannels(c);
  return k ? { rgb: [k[0], k[1], k[2]], alpha: k[3] } : { rgb: BLACK, alpha: 1 };
}

export function hexRgb(hex: string, fallback: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim()) ?? /^#?([0-9a-f]{6})$/i.exec(fallback)!;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const mix = (a: RGB, b: RGB, u: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * u)) as RGB;
const css = (c: RGB, alpha = 1) => (alpha >= 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${alpha.toFixed(3)})`);
const ramp = (t: number, lo: number, hi: number) => (t <= lo ? 0 : t >= hi ? 1 : (t - lo) / (hi - lo));

/**
 * A changing bond's colour part way (t from 0 to 1) through its step. Breaking: its own colour
 * (`drawn`, black when it has none) to the breaking colour, fading to a pale trace, then back to
 * its own as drawn. Forming: its own to the forming colour, held, then back. Undefined while it is
 * still drawn as it is.
 */
export function changeColor(kind: 'break' | 'form', t: number, colors: ChangeColors = DEFAULT_CHANGE_COLORS, drawn?: string): string | undefined {
  const { rgb: own, alpha } = ownRgb(drawn);
  const settle = ramp(t, 0.85, 1);
  if (kind === 'break') {
    const c = hexRgb(colors.breaking, DEFAULT_CHANGE_COLORS.breaking);
    const on = ramp(t, 0, 0.3), fade = ramp(t, 0.35, 0.65);
    if (settle > 0) return css(mix(c, own, settle), 0.25 + (alpha - 0.25) * settle);
    if (on < 1) return css(mix(own, c, on), alpha + (1 - alpha) * on);
    return css(c, 1 - 0.75 * fade);
  }
  const c = hexRgb(colors.forming, DEFAULT_CHANGE_COLORS.forming);
  const on = ramp(t, 0.35, 0.65);
  if (settle > 0) return css(mix(c, own, settle), 1 + (alpha - 1) * settle);
  return on > 0 ? css(mix(own, c, on), alpha + (1 - alpha) * on) : undefined;
}

/**
 * The part of the drawing the scheme takes: its structures (those above and below its arrows too,
 * which stay as drawn), and the arrows, text and lines among them.
 */
export function schemeCopy(doc: Doc, plan: Plan): Doc {
  const atoms = new Set([...plan.groups.flat(), ...(plan.still ?? [])]);
  const out = new Doc();
  out.style = { ...doc.style };
  out.background = doc.background;
  if (!atoms.size) return out;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const grow = (x: number, y: number) => { x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y); };
  for (const id of atoms) { const a = doc.atoms.get(id); if (a) grow(a.x, a.y); }
  for (const id of plan.arrows) { const r = id !== null ? doc.arrows.get(id) : undefined; if (r) { grow(r.tail.x, r.tail.y); grow(r.head.x, r.head.y); } }
  const m = 1.5 * doc.style.bondLength;
  const box: Rect = { x1: x1 - m, y1: y1 - m, x2: x2 + m, y2: y2 + m };
  const inside = (x: number, y: number) => x >= box.x1 && x <= box.x2 && y >= box.y1 && y <= box.y2;
  // the text among them: every condition the arrows have, however far up its lines reach, and any
  // other whose box (not just where its first line starts) meets theirs
  const texts = new Set(plan.texts ?? []), measure = plainMeasure(doc);
  // (nor what a figure hidden in the Selection Pane drew, which has no Hide of its own)
  const hidden = figureHeld(doc).hidden;
  const meets = (r: Rect) => r.x1 <= box.x2 && r.x2 >= box.x1 && r.y1 <= box.y2 && r.y2 >= box.y1;
  out.bulk(() => {
    for (const id of atoms) {
      const a = doc.atoms.get(id);
      if (!a) continue;
      const copy = structuredClone(a);
      if (copy.multi) copy.multi = copy.multi.filter((x) => atoms.has(x));
      out.addAtom(a.x, a.y, a.z, copy);
    }
    for (const b of doc.bonds.values()) if (atoms.has(b.a1) && atoms.has(b.a2)) out.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b));
    for (const r of doc.arrows.values()) if (arrowDrawn(doc, r) && (plan.arrows.includes(r.id) || (inside(r.tail.x, r.tail.y) && inside(r.head.x, r.head.y)))) out.addArrow(structuredClone(r));
    for (const c of doc.captions.values()) if (!c.ph && !c.hidden && !c.ole?.hidden && !hidden.captions.has(c.id) && (texts.has(c.id) || meets(measure.captionBox(c)))) out.addCaption(structuredClone(c));
    const take = new Set<number>();
    for (const s of doc.shapes.values()) {
      if (s.hidden || s.ole?.hidden) continue;
      const fill = s.kind === 'ring' && !!s.ring?.length && s.ring.every((a) => atoms.has(a));
      const line = s.kind === 'line' && inside(s.x1, s.y1) && inside(s.x2, s.y2);
      // every symbol on the structures, as drawn: circled charges, radical-ion signs, lone pairs,
      // radical dots, partial charges. Those stuck to a copied atom (only the atom counts: the
      // others in its pin just set its direction), on a bond or gap between copied atoms, or not
      // stuck to any and among the structures. (An atom with a circled charge leaves the charge off
      // its label, so without the sign it would show none.)
      const pinned = (p: NonNullable<typeof s.pin>) => (p.on === 'atom' ? atoms.has(p.ref[0]) : p.ref.length >= 2 && atoms.has(p.ref[0]) && atoms.has(p.ref[1]));
      const sign = s.kind === 'symbol' && (s.pin ? pinned(s.pin) : inside((s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2));
      // chemistry brackets and orbitals (their lobes and spheres, drawn here or read from a file)
      // on or among the structures, as the slide's picture of the scheme keeps them (coordinators
      // #796, from #902); a bracket's other half and an orbital's other parts come too (below)
      const chem = (s.kind === 'bracket' || !!s.orb || !!s.orbital) && (s.pin ? pinned(s.pin) : inside((s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2));
      if (fill || line || sign || chem) take.add(s.id);
    }
    // (worked through until nothing more comes, as a ChemDraw orbital's lobes each meet the next)
    const todo = [...take], partsOf = orbitalPartsOf(doc);
    const add = (t: Shape) => { if (!t.hidden && !t.ole?.hidden && !take.has(t.id)) { take.add(t.id); todo.push(t.id); } };
    while (todo.length) {
      const s = doc.shapes.get(todo.pop()!)!;
      if (s.kind === 'bracket' && s.bracketPair !== undefined) {
        for (const t of doc.shapes.values()) if (t.kind === 'bracket' && t.bracketPair === s.bracketPair) add(t);
      } else if (s.orb) {
        // (only this orbital's parts: a group can hold several orbitals, one far from the scheme)
        for (const t of partsOf(s.id)) add(t);
      } else if (s.orbital && s.grp !== undefined) {
        // (a ChemDraw orbital's other parts: those in its group touching it, as an orbital's lobes
        // meet at their atom, and not stuck to another atom)
        for (const t of doc.shapes.values()) if (t.grp === s.grp && t.orbital && !t.orb && sameOrbital(s, t)) add(t);
      }
    }
    for (const s of doc.shapes.values()) if (take.has(s.id)) out.addShape(structuredClone(s));
  });
  return out;
}

/**
 * The whole scheme as a clip, with the same frames, size and drawing calls as a morph clip, so the
 * window's preview and its GIF, MP4 and PNG saving work on either.
 */
export class SchemeClip {
  readonly frames: [number, number][];
  readonly box: Rect;
  readonly rate: number;
  readonly changes: BondChanges[];
  private readonly drawing: Doc;
  private readonly plain = new Map<number, string | undefined>();

  constructor(doc: Doc, plan: Plan, readonly steps: Step[], readonly timing: Timing, private r: Renderer, gif = false, readonly colors: ChangeColors = DEFAULT_CHANGE_COLORS, pad = 6) {
    this.rate = gif ? gifRate(timing.fps) : timing.fps;
    this.frames = timeline(steps.length, timing, this.rate);
    this.drawing = schemeCopy(doc, plan);
    const came = newReagents(doc, plan, steps);
    this.changes = steps.map((s, i) => bondChanges(s, came[i]));
    for (const b of this.drawing.bonds.values()) this.plain.set(b.id, b.color);
    const b = this.drawing.bounds();
    // (the drawing's bounds count each atom as a point: a label can reach well past it)
    r.useStyle(this.drawing);
    if (b) for (const a of this.drawing.atoms.values()) for (const q of r.atomLayout(this.drawing, a).boxes) { b.x1 = Math.min(b.x1, q.x1); b.y1 = Math.min(b.y1, q.y1); b.x2 = Math.max(b.x2, q.x2); b.y2 = Math.max(b.y2, q.y2); }
    this.box = b ? { x1: b.x1 - pad, y1: b.y1 - pad, x2: b.x2 + pad, y2: b.y2 + pad } : { x1: 0, y1: 0, x2: 1, y2: 1 };
  }

  get length(): number { return this.frames.length; }
  get seconds(): number { return this.frames.length / this.rate; }

  /**
   * The colours at (step, t): a whole bond's colour (its σ bond going or coming), and the colour of
   * the π lines of bonds that only change order; everything else as drawn.
   */
  colorsAt(step: number, t: number): { bonds: Map<number, string | undefined>; pi: Map<number, { n: number; color: string }> } {
    const bonds = new Map(this.plain);
    const pi = new Map<number, { n: number; color: string }>();
    const ch = this.changes[step];
    if (!ch) return { bonds, pi };
    const put = (c: BondChange, color: string | undefined) => {
      if (!bonds.has(c.id) || color === undefined) return;
      if (c.lines === 0) bonds.set(c.id, color);
      else pi.set(c.id, { n: c.lines, color });
    };
    for (const c of ch.breaking) put(c, changeColor('break', t, this.colors, this.plain.get(c.id)));
    for (const c of ch.forming) put(c, changeColor('form', t, this.colors, this.plain.get(c.id)));
    return { bonds, pi };
  }

  paintAt(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, step: number, t: number): void {
    const { bonds, pi } = this.colorsAt(step, t);
    for (const b of this.drawing.bonds.values()) {
      const c = bonds.get(b.id);
      if (c === undefined) delete b.color; else b.color = c;
    }
    this.r.piColors = pi.size ? pi : null;
    try {
      this.r.drawDocument(ctx as CanvasRenderingContext2D, this.drawing);
    } finally {
      this.r.piColors = null;
    }
  }

  draw(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, i: number, scale: number, paper = '#ffffff'): void {
    const [step, t] = this.frames[Math.max(0, Math.min(this.frames.length - 1, i))] ?? [0, 0];
    const w = Math.ceil((this.box.x2 - this.box.x1) * scale), h = Math.ceil((this.box.y2 - this.box.y1) * scale);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, w, h);
    ctx.setTransform(scale, 0, 0, scale, -this.box.x1 * scale, -this.box.y1 * scale);
    this.paintAt(ctx, step, t);
    ctx.restore();
  }

  size(scale: number): { w: number; h: number } {
    return { w: Math.ceil((this.box.x2 - this.box.x1) * scale), h: Math.ceil((this.box.y2 - this.box.y1) * scale) };
  }
}

/**
 * Two parts of a ChemDraw orbital in one group: touching (within a point, as turned), as an
 * orbital's lobes meet at their atom, and not stuck to two different atoms.
 */
function sameOrbital(s: Shape, t: Shape): boolean {
  const at = (x: Shape) => (x.pin?.on === 'atom' ? x.pin.ref[0] : undefined);
  if (at(s) !== undefined && at(t) !== undefined && at(s) !== at(t)) return false;
  const a = shapeBox(s), b = shapeBox(t);
  return a.x1 - 1 <= b.x2 && b.x1 - 1 <= a.x2 && a.y1 - 1 <= b.y2 && b.y1 - 1 <= a.y2;
}
