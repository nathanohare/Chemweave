// Tidying and laying out reaction schemes. Clean Up Reaction spaces each step evenly: starting
// materials in line before the arrow with + signs between them, products after it, conditions
// centred above and below it, and the arrow sized to fit its conditions. Steps that follow on
// from one another (a product that is the next step's starting material) are laid out in turn, on
// one line, with every arrow the same length; a scheme wrapped onto more rows keeps its rows.

import type { Arrow, Doc, StepRoles } from '../model';
import type { Rect, Vec } from '../geom';
import { add, dot, mul, sub } from '../geom';
import { isHidden } from '../live/visible';
import { figureHeld } from '../editor/frames';
import { heldWith } from './bracket-refit';
import { labelNumber } from './compound-numbers';
import { focalPoint } from './focal';
import type { Measure } from '../editor/arrange';
import { atomsShiftedBy, moveItemShape, arrowFrame, chartArrow, inFrame, interpretArrow, isReactionArrow, isSequenceArrow, isStep, itemFinder, linkRows, rolesOf, ROLE_LIMITS, schemeItems, setRoleLimits, type Frame, type Item } from './reaction';
import { allStepBoxes, joinedByPlus, moveShapesRound, moveTextBeside, mostRoom, mostStackRoom, outerBox, reachBoxes, reachRound, shapesRound, stepBoxMover, textBeside } from './scheme-shapes';
import { plainText } from '../richtext';
import { minOf } from '../io/min-max';
import { clampSchemeDistance, SCHEME_LIMITS, type SchemeDistance } from '../style';
import type { ArrowTextSide, Caption } from '../model';
import { isNumberedList } from './step-list';
import { SINGLE } from '../text/layout';
import { structureMover } from './move-structure';

export { clampSchemeDistance, SCHEME_LIMITS, type SchemeDistance };

/** Spacing, as fractions of the bond length (ChemDraw-like: an arrow starts about half a bond from a structure). */
export const SPACING = {
  /** Between an arrow's end and a structure. */
  gap: 0.75,
  /** Either side of a + sign. */
  plus: 0.45,
  /** Between the arrow and the conditions above or below it. */
  conditions: 0.25,
  /** Between lines of conditions stacked on one another. */
  stack: 0.12,
  /** Between the text below an arrow and the Results line under it. */
  results: 0.2,
  /** Shortest arrow. */
  minArrow: 2.8,
  /** Extra arrow length beyond the widest condition, at each end. */
  overhang: 0.35,
};

/**
 * The person's own scheme settings (Chemistry > Reactions and Schemes > Scheme Settings): distances in points, or null to
 * follow the drawing's bond length (the fractions above). Used by Clean Up Reaction, Arrange
 * Scheme and the text typed above and below arrows.
 */
export interface SchemePrefs {
  /** Between an arrow's end and the structures. */
  structGap: number | null;
  /** Either side of a + sign. */
  plusGap: number | null;
  /** Between an arrow and the text above it (and below it, unless textGapBelow says otherwise). */
  textGap: number | null;
  /** Between an arrow and the text below it: null for the same as above. */
  textGapBelow?: number | null;
  /** Text above and below arrows: its size (null: the drawing's caption size) and how its lines line up. */
  textSize: number | null;
  textAlign: 'left' | 'center' | 'right';
  /** How the lines of text below an arrow line up: null for the same as above. */
  textAlignBelow?: 'left' | 'center' | 'right' | null;
  /** How the Results line (yield, ee, dr) under the text below lines up: null for the same as below. */
  textAlignResults?: 'left' | 'center' | 'right' | null;
  /** Between the text below an arrow and the Results line: null to follow the bond length. */
  resultsGap?: number | null;
  /**
   * The least distance between an arrow and its Results line, so a yield with no text above it
   * still sits clear of the arrow: null for the height of one line of the text below the arrow.
   */
  resultsMin?: number | null;
  /** Text that is a numbered list of steps (1. n-BuLi; 2. PhCHO) lines up on the left, whatever the alignment. */
  listLeft?: boolean;
  /** The "+" boxes above and below new reaction arrows. */
  helpers: boolean;
  /** Arrows grow or shrink to fit their text (moving the products along), when it is typed and on Clean Up. */
  fit: boolean;
  /** With fit: arrow before the text starts, and between the text's end and the arrowhead. */
  lead: number | null;
  headGap: number | null;
  /** Clean Up Reaction makes the arrows of a scheme that point the same way all the same length (the longest one's). */
  sameLength: boolean;
  /** Shortest arrow, or null for the usual (from the bond length). A Smart Scheme's own format sets it. */
  arrowLength?: number | null;
  /**
   * How far past a reaction arrow's head (or before its tail) a structure can be and still be its
   * product (or starting material), in bond lengths; null for 3.
   */
  roleReach?: number | null;
  /** How far either side of the line an arrow points along such a structure can be, in bond lengths; null for 1. */
  roleLane?: number | null;
  /** Number Compounds puts a new number above a yield or other text already under the structure, which moves down (else below it). */
  numberAbove: boolean;
}

export const DEFAULT_SCHEME_PREFS: SchemePrefs = { structGap: null, plusGap: null, textGap: null, textGapBelow: null, textSize: null, textAlign: 'center', textAlignBelow: null, textAlignResults: null, resultsGap: null, resultsMin: null, listLeft: true, helpers: true, fit: true, lead: null, headGap: null, sameLength: true, roleReach: null, roleLane: null, numberAbove: false };

export const schemePrefs: SchemePrefs = { ...DEFAULT_SCHEME_PREFS };

const ALIGNS = ['left', 'center', 'right'] as const;
const isAlign = (v: unknown): v is 'left' | 'center' | 'right' => (ALIGNS as readonly unknown[]).includes(v);

/** Change the scheme settings (from the saved settings or the dialog). */
export function setSchemePrefs(p: Partial<SchemePrefs>): void {
  Object.assign(schemePrefs, p);
  setRoleLimits({ reach: schemePrefs.roleReach, lane: schemePrefs.roleLane });
}

/**
 * The scheme settings for a drawing: its drawing style's own (gaps, how text lines up, fitting
 * the arrow to its text), and the app's for the rest.
 */
export function prefsOf(doc: Doc): SchemePrefs {
  const own = doc.style.scheme;
  if (!own) return schemePrefs;
  const p = { ...schemePrefs };
  for (const [k, v] of Object.entries(own)) if (v !== undefined) (p as Record<string, unknown>)[k] = v;
  return p;
}

/** Run `fn` with these scheme settings in place of the saved ones (a preview of settings not kept yet). */
export function withSchemePrefs<T>(p: Partial<SchemePrefs>, fn: () => T): T {
  const was = { ...schemePrefs };
  Object.assign(schemePrefs, p);
  // (how far a structure can be from an arrow and still be its starting material or product, too)
  setRoleLimits({ reach: schemePrefs.roleReach, lane: schemePrefs.roleLane });
  try { return fn(); } finally {
    // exactly as they were: a setting the saved ones don't have (a Smart Scheme's own shortest arrow) goes again
    for (const k of Object.keys(schemePrefs)) if (!(k in was)) delete (schemePrefs as unknown as Record<string, unknown>)[k];
    Object.assign(schemePrefs, was);
    setRoleLimits({ reach: schemePrefs.roleReach, lane: schemePrefs.roleLane });
  }
}

/** Read saved scheme settings, keeping only what makes sense. */
export function parseSchemePrefs(raw: unknown): SchemePrefs {
  const out = { ...DEFAULT_SCHEME_PREFS };
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  const len = (v: unknown) => (typeof v === 'number' && isFinite(v) && v >= 0 && v <= 500 ? v : null);
  // (nonsense dropped; a sensible number kept in its range)
  for (const k of Object.keys(SCHEME_LIMITS) as SchemeDistance[]) out[k] = len(r[k]) === null ? null : clampSchemeDistance(k, r[k]) ?? null;
  out.textSize = len(r.textSize) || null;
  if (isAlign(r.textAlign)) out.textAlign = r.textAlign;
  if (isAlign(r.textAlignBelow)) out.textAlignBelow = r.textAlignBelow;
  if (isAlign(r.textAlignResults)) out.textAlignResults = r.textAlignResults;
  if (typeof r.listLeft === 'boolean') out.listLeft = r.listLeft;
  if (typeof r.helpers === 'boolean') out.helpers = r.helpers;
  if (typeof r.fit === 'boolean') out.fit = r.fit;
  if (typeof r.sameLength === 'boolean') out.sameLength = r.sameLength;
  if (typeof r.numberAbove === 'boolean') out.numberAbove = r.numberAbove;
  const bonds = (v: unknown) => (typeof v === 'number' && isFinite(v) && v > 0 ? Math.min(20, Math.max(0.2, v)) : null);
  out.roleReach = bonds(r.roleReach);
  out.roleLane = bonds(r.roleLane);
  return out;
}

/** The spacings for a drawing with this bond length, in points. */
export function spacing(bond: number, p: SchemePrefs = schemePrefs) {
  const over = SPACING.overhang * bond;
  const conditions = p.textGap ?? SPACING.conditions * bond;
  return {
    gap: p.structGap ?? SPACING.gap * bond,
    plus: p.plusGap ?? SPACING.plus * bond,
    conditions,
    /** Between the arrow and the text below it. */
    conditionsBelow: p.textGapBelow ?? conditions,
    /** Between the text below the arrow and the Results line under it. */
    results: p.resultsGap ?? SPACING.results * bond,
    stack: SPACING.stack * bond,
    minArrow: p.arrowLength ?? SPACING.minArrow * bond,
    lead: p.lead ?? over,
    headGap: p.headGap ?? over,
  };
}

/**
 * The least distance between an arrow and its Results line (Settings > Schemes, or the drawing
 * style's): as set, else one line of the text below the arrow (its size times single spacing).
 */
export function resultsFloor(doc: Doc, p: SchemePrefs = prefsOf(doc)): number {
  if (p.resultsMin !== null && p.resultsMin !== undefined) return p.resultsMin;
  return (doc.style.arrowTextSize ?? p.textSize ?? doc.style.captionSize) * SINGLE;
}

/** How long an arrow is to fit text this wide (its head this long), as the settings ask. */
export function fittedLength(widest: number, headLength: number, bond: number, p: SchemePrefs = schemePrefs): number {
  const sp = spacing(bond, p);
  return Math.max(sp.minArrow, sp.lead + widest + sp.headGap + headLength);
}

/** How the lines of text on one side of an arrow line up (the drawing's setting; an arrow can have its own, arrow-text.ts sideAlign). */
export const alignOn = (p: SchemePrefs, side: 'above' | 'below' | 'results'): 'left' | 'center' | 'right' =>
  side === 'results' ? p.textAlignResults ?? p.textAlignBelow ?? p.textAlign : side === 'below' ? p.textAlignBelow ?? p.textAlign : p.textAlign;

const listText = (texts: Caption[] | undefined) => !!texts?.length && isNumberedList(texts.map((c) => plainText(c.runs)).join('\n'));

/** How one side of an arrow's text lines up with these settings: the arrow's own choice, a numbered list on the left, or the settings'. */
export function alignFor(r: Arrow, side: ArrowTextSide, texts: Caption[] | undefined, p: SchemePrefs): 'left' | 'center' | 'right' {
  return r.textLook?.align?.[side] ?? (p.listLeft !== false && listText(texts) ? 'left' : alignOn(p, side));
}

/** The alignment a side's captions are given when lined up: the arrow's own or a list's left; undefined leaves them as they are. */
export function justifyFor(r: Arrow, side: ArrowTextSide, texts: Caption[], p: SchemePrefs): 'left' | 'center' | 'right' | undefined {
  return r.textLook?.align?.[side] ?? (p.listLeft !== false && listText(texts) ? 'left' : undefined);
}

/** The gap between an arrow and its text on one side. */
export const textGapOn = (sp: ReturnType<typeof spacing>, side: 'above' | 'below'): number => (side === 'below' ? sp.conditionsBelow : sp.conditions);

/** Where along an arrow (from its tail) a line of text this wide starts, in a block `widest` wide, on one side of it. */
export function lineStart(width: number, widest: number, length: number, headLength: number, bond: number, p: SchemePrefs = schemePrefs, side: 'above' | 'below' | 'results' = 'above', how?: 'left' | 'center' | 'right'): number {
  const sp = spacing(bond, p);
  // with fitting the block starts after the lead; otherwise it is centred on the arrow's shaft
  const start = p.fit ? sp.lead : (length - headLength - widest) / 2;
  const block = Math.max(0, start);
  const align = how ?? alignOn(p, side);
  return align === 'left' ? block : align === 'right' ? block + widest - width : block + (widest - width) / 2;
}

export interface SchemePlan {
  /** How far each item moves, by its reference. */
  shifts: Map<string, Vec>;
  /** New ends (and roles) for arrows. */
  arrows: Map<number, { tail: Vec; head: Vec; sweep?: number; step: StepRoles; plain?: boolean }>;
  /** + signs to add, by the arrow whose step they belong to, centred on the point given. */
  plusses: { arrow: number; at: Vec; role: 'reactants' | 'products' }[];
  /** How text beside an arrow lines up, where its arrow says (or it is a numbered list), by caption id. */
  justify?: Map<number, 'left' | 'center' | 'right'>;
}

/** A reaction step, or (plain) a resonance or retrosynthetic arrow lining up with what it joins. */
interface Step { arrow: Arrow; roles: StepRoles; plain?: boolean }

/** The roles Clean Up Reaction works with: chosen by hand, or worked out again from where things are now. */
function rolesFor(r: Arrow, items: Item[], bond: number, doc: Doc): StepRoles {
  if (r.step?.manual) return r.step;
  const got = interpretArrow(r, items, bond);
  if (isStep(got) || !r.step) return got;
  // the stored roles, less what has since moved out of line with the arrow
  return rolesOf(r, items, bond, doc);
}

/** Captions that label a structure (its compound number, say): short text just below it (`long`: of any length, and one wider than its structure may stick out to a side). */
export function labelsOf(items: Item[], used: Set<Item>, doc: Doc, bond: number, long = false): Map<Item, Item[]> {
  const out = new Map<Item, Item[]>();
  const structures = items.filter((it) => it.atoms.length);
  const byAtom = new Map<number, Item>();
  for (const s of structures) for (const a of s.atoms) byAtom.set(a, s);
  for (const it of items) {
    if (it.caption === undefined || used.has(it) || it.plus) continue;
    const c = doc.captions.get(it.caption)!;
    // an ID label tied to a structure is its label wherever it sits; other tied captions aren't labels
    if (c.attach) {
      const s = c.attach.role === 'label' ? c.attach.atoms.map((a) => byAtom.get(a)).find((x) => x) : undefined;
      if (s) out.set(s, [...(out.get(s) ?? []), it]);
      continue;
    }
    const text = plainText(c.runs).trim();
    // compound numbers are short: 1, 2a, (±)-3
    if (!long && (text.length > 8 || text.includes('\n'))) continue;
    const cx = (it.box.x1 + it.box.x2) / 2;
    let best: Item | null = null, bestD = Infinity;
    for (const s of structures) {
      if (long ? it.box.x1 > s.box.x2 || it.box.x2 < s.box.x1 : cx < s.box.x1 || cx > s.box.x2) continue;
      const under = it.box.y1 >= s.box.y2 - 2 ? it.box.y1 - s.box.y2 : Infinity;
      const off = long ? 0.01 * Math.abs(cx - (s.box.x1 + s.box.x2) / 2) : 0;
      if (under + off >= 1.4 * bond) continue;
      // (under two structures at once, it is that of the one its middle is under, or nearer to, whichever reaches a little lower)
      const d = under + (long ? Math.max(0, s.box.x1 - cx, cx - s.box.x2) : 0) + off;
      if (d < bestD) { best = s; bestD = d; }
    }
    if (best) out.set(best, [...(out.get(best) ?? []), it]);
  }
  return out;
}

/**
 * Short captions an arrow elsewhere in the drawing holds or reads as its text (stored in its step,
 * or read above or below it), by reference. Convert to Smart Scheme leaves these with their arrow
 * rather than taking them as a structure's number.
 */
export function arrowTextRefs(items: Item[], doc: Doc, bond: number): Set<string> {
  return new Set(arrowTexts(items, doc, bond).keys());
}

/**
 * arrowTextRefs, each with what else its arrows have over and under them (by reference): a
 * structure drawn as a reagent over an arrow keeps the number just under it, though the arrow
 * reads that too as its text.
 */
function arrowTexts(items: Item[], doc: Doc, bond: number): Map<string, Set<string>> {
  const stored = new Map<string, Set<string>>(), read = new Map<string, Set<string>>();
  const note = (into: Map<string, Set<string>>, ref: string, over: string[]) => {
    let s = into.get(ref);
    if (!s) into.set(ref, s = new Set());
    for (const o of over) if (o !== ref) s.add(o);
  };
  for (const r of doc.arrows.values()) {
    if (isHidden(r) || figureHeld(doc).hidden.arrows.has(r.id)) continue;
    const readNow = !r.step?.manual && (isReactionArrow(r) || isSequenceArrow(r)) && !chartArrow(doc, r.id), now = readNow ? rolesOf(r, items, bond, doc) : null;
    if (r.step) {
      // (what its step says, less a compound number since moved off the arrow; a yield stays its own wherever it is)
      const still = now && new Set([...now.reactants, ...now.products, ...now.above, ...now.below, ...now.inside ?? []]);
      const moved = (ref: string) => { const c = still && !still.has(ref) && ref[0] === 'c' ? doc.captions.get(+ref.slice(1)) : undefined; return !!c && labelNumber(plainText(c.runs)) !== null; };
      const over = [...r.step.above, ...r.step.below];
      for (const refs of [r.step.reactants, r.step.products, r.step.above, r.step.below, r.step.inside ?? []]) {
        for (const ref of refs) if (!moved(ref)) note(stored, ref, over);
      }
    }
    if (!now) continue;
    const { above, below } = now;
    for (const ref of [...above, ...below]) note(read, ref, [...above, ...below]);
  }
  // (an ID label tied to a structure stays its label, whatever an arrow reads it as)
  for (const it of items) if (it.caption !== undefined && doc.captions.get(it.caption)?.attach?.role === 'label') read.delete(it.ref);
  for (const [ref, over] of read) for (const o of over) note(stored, ref, [o]);
  for (const ref of read.keys()) if (!stored.has(ref)) stored.set(ref, new Set());
  return stored;
}

/** The words Resonance Structures writes under the structures it draws: their grade, not a compound's number. */
export const RESONANCE_WORDS: ReadonlySet<string> = new Set(['Major', 'Equivalent', 'Minor', 'Contributor', 'Hybrid']);

/**
 * The compound numbers under each structure (labelsOf), less the short captions an arrow holds or
 * reads as its text (a condition such as H2, a yield): those are the arrow's, not a structure's
 * number, unless the structure is itself drawn over or under that arrow (a reagent's number).
 * Number Compounds, the next free number and the label checks read numbers this way.
 */
export function compoundLabels(items: Item[], doc: Doc, bond: number): Map<Item, Item[]> {
  const labels = labelsOf(items, new Set(), doc, bond);
  // (nor what Resonance Structures writes under its own: Major, Minor, Hybrid)
  for (const [s, ls] of labels) {
    const kept = ls.filter((l) => l.caption === undefined || !RESONANCE_WORDS.has(plainText(doc.captions.get(l.caption)!.runs).trim()));
    if (kept.length < ls.length) { if (kept.length) labels.set(s, kept); else labels.delete(s); }
  }
  const away = arrowTexts(items, doc, bond);
  takeArrowTexts(labels, away);
  return labels;
}

/** The texts under each structure that move with it (labelsOf), less a short condition of another arrow, which stays with that arrow. */
export function numbersOf(items: Item[], used: Set<Item>, doc: Doc, bond: number): Map<Item, Item[]> {
  const labels = labelsOf(items, used, doc, bond);
  if (labels.size) takeArrowTexts(labels, arrowTexts(items, doc, bond));
  return labels;
}

/** Takes what an arrow has as its text (arrowTexts) out of the numbers under each structure, unless the structure is itself over or under that arrow. */
function takeArrowTexts(labels: Map<Item, Item[]>, away: ReadonlyMap<string, ReadonlySet<string>>): void {
  if (!away.size) return;
  for (const [s, ls] of labels) {
    const kept = ls.filter((l) => !away.has(l.ref) || away.get(l.ref)!.has(s.ref));
    if (kept.length) labels.set(s, kept); else labels.delete(s);
  }
}

/** The texts standing under a structure, top first. */
export interface TextsUnder { ids: number[]; box: Rect; /** Whether some are tied below it (Add Caption, the Analysis panel's descriptors). */ tied: boolean; /** Whether one is an arrow's text, which stays where it is: the conditions under a structure drawn over that arrow. */ fixed?: boolean }

/**
 * The yields and other text standing under a structure (its number left out, `skip`), whatever their length:
 * each under the one before, no more than 1.4 bonds on, its middle under the structure or the text where
 * a number would go. A text longer
 * than a yield line (a legend) counts only when a number under the structure would run into it. Text
 * an arrow reads as its own isn't the structure's, as in compoundLabels, nor is text nearer the middle of another structure
 * beside this one. Undefined when there is none.
 */
export function textsUnder(items: Item[], doc: Doc, bond: number): (it: Item, skip?: ReadonlySet<number>) => TextsUnder | undefined {
  const away = arrowTexts(items, doc, bond);
  const texts = items.filter((t) => t.caption !== undefined && !t.plus).sort((a, b) => a.box.y1 - b.box.y1);
  const structures = items.filter((s) => s.atoms.length), middle = (s: Item) => (s.box.x1 + s.box.x2) / 2;
  // (the ions of a grouped salt share its text)
  const group = (s: Item) => doc.atoms.get(s.atoms[0])?.grp;
  const nearer = (t: Item, it: Item) => structures.some((s) => s !== it && t.box.y1 >= s.box.y2 - 2 && t.box.y1 - s.box.y2 <= 1.4 * bond && !(group(s) !== undefined && group(s) === group(it))
    && Math.abs(middle(s) - middle(t)) < Math.abs(middle(it) - middle(t)) - 1e-6);
  return (it, skip) => {
    const own = new Set(it.atoms), ids: number[] = [], mid = (it.box.x1 + it.box.x2) / 2;
    let box: Rect | undefined, tied = false, fixed = false;
    for (const t of texts) {
      const id = t.caption!, c = doc.captions.get(id)!, cx = (t.box.x1 + t.box.x2) / 2;
      if (skip?.has(id) || t.box.y1 < it.box.y2 - 2) continue;
      if ((cx < it.box.x1 || cx > it.box.x2) && (t.box.x1 > mid + 0.5 * bond || t.box.x2 < mid - 0.5 * bond)) continue;
      const gap = t.box.y1 - (box?.y2 ?? it.box.y2);
      if (gap > 1.4 * bond) break;
      if (c.attach) {
        if (c.attach.role === 'label' || c.attach.side !== 'below' || !c.attach.atoms.some((a) => own.has(a))) continue;
        tied = true;
      } else {
        const reads = away.get(t.ref);
        if (reads && !reads.has(it.ref)) continue;
        if (nearer(t, it)) continue;
        if (reads) fixed = true;
        if (plainText(c.runs).trim().length > 40 && gap > bond) continue;
      }
      ids.push(id);
      box = box ? { x1: Math.min(box.x1, t.box.x1), y1: box.y1, x2: Math.max(box.x2, t.box.x2), y2: Math.max(box.y2, t.box.y2) } : { ...t.box };
    }
    return box && { ids, box, tied, ...(fixed ? { fixed } : {}) };
  };
}

/** Point at (t, s) in a frame. */
const at = (f: Frame, t: number, s: number): Vec => add(f.tail, add(mul(f.u, t), mul(f.n, s)));

/** An arrow pointing within a few degrees of across or down the page is set straight. */
function straighten(f: Frame): Frame {
  const ang = Math.atan2(f.u.y, f.u.x);
  const q = Math.round(ang / (Math.PI / 2)) * (Math.PI / 2);
  if (Math.abs(ang - q) > 4 * (Math.PI / 180)) return f;
  const u = { x: Math.round(Math.cos(q)), y: Math.round(Math.sin(q)) };
  let n = { x: u.y, y: -u.x };
  if (n.y > 1e-9) n = { x: -n.x, y: -n.y };
  return { ...f, u, n };
}

/** What locked figures hold (figureHeld), with the structures that share a pair of repeat brackets with one: moved without it, a salt's other ion would leave the brackets, or take them along. */
export function lockedParts(doc: Doc): ReturnType<typeof figureHeld>['locked'] {
  const locked = figureHeld(doc).locked;
  return locked.atoms.size ? { ...locked, atoms: heldWith(doc, locked.atoms) } : locked;
}

/** Whether a scheme item is locked: in a locked figure (`held`: lockedParts), or a locked picture. */
export const isLockedItem = (doc: Doc, held: ReturnType<typeof figureHeld>['locked'], it: Item): boolean =>
  it.atoms.some((id) => held.atoms.has(id)) || (it.caption !== undefined && held.captions.has(it.caption)) || (it.shape !== undefined && !!doc.shapes.get(it.shape)?.locked);

/**
 * Clean Up Reaction: a plan for tidying the steps of these arrows (all reaction arrows when none
 * are given). Returns null when there is no reaction step to tidy.
 */
export function planCleanUp(doc: Doc, m: Measure, arrowIds?: Iterable<number>, override?: Partial<SchemePrefs>, extra?: PlanExtra): SchemePlan | null {
  // (in the drawing style's own scheme settings, where it has them)
  if (override) return withSchemePrefs({ ...prefsOf(doc), ...override }, () => planIn(doc, m, arrowIds, extra));
  return doc.style.scheme ? withSchemePrefs(prefsOf(doc), () => planIn(doc, m, arrowIds, extra)) : planIn(doc, m, arrowIds, extra);
}

/**
 * `held` is set when a step was left as it is because of a locked figure (so "already tidy" would be wrong). `fixStructures`:
 * the structures that don't move (Lock Structures): those of these atoms, or all (true). The arrows, text and + signs between them are laid out again.
 */
export interface PlanExtra { held?: boolean; fixStructures?: true | ((atom: number) => boolean); only?: SchemeParts }

/** What of a drawing is read as its scheme's parts (a reaction just pasted): what else lies near its arrows is not in it. */
export interface SchemeParts { atoms: ReadonlySet<number>; captions: ReadonlySet<number>; shapes: ReadonlySet<number> }

const itemsOf = (doc: Doc, m: Measure, only?: SchemeParts): Item[] => {
  const all = schemeItems(doc, m);
  return only ? all.filter((it) => (it.atoms.length ? it.atoms.some((id) => only.atoms.has(id)) : it.caption !== undefined ? only.captions.has(it.caption) : it.shape !== undefined && only.shapes.has(it.shape))) : all;
};

const PARTS = ['reactants', 'products', 'above', 'below', 'plusses'] as const;

/** Every step Clean Up Reaction reads: the straight arrows of the drawing with their roles, and the resonance and retrosynthetic arrows. */
function stepsRead(doc: Doc, items: Item[]): Step[] {
  const bond = doc.style.bondLength;
  const all: Step[] = [];
  for (const r of doc.arrows.values()) {
    // (curved arrows, arcs or Bézier curves, as round a catalytic cycle, are laid out by Chemistry > Reactions and Schemes > Arrange Scheme)
    // (nor is an arrow of a chart drawn in a frame: an energy diagram's, an MO diagram's axis)
    // (nor one hidden in the Selection Pane, which isn't drawn)
    // (every step is read, the chosen ones or not: what a step that is left as it is shares with a chosen one is known below)
    if (r.sweep || r.bez?.length || chartArrow(doc, r.id) || isHidden(r) || figureHeld(doc).hidden.arrows.has(r.id)) continue;
    if (isReactionArrow(r)) all.push({ arrow: r, roles: rolesFor(r, items, bond, doc) });
    // a resonance or retrosynthetic arrow: lined up with the structures it joins, but not a step
    else if (isSequenceArrow(r)) all.push({ arrow: r, roles: interpretArrow(r, items, bond), plain: true });
  }
  // a row of a wrapped scheme goes on from the last product of the row above
  linkRows(all, items, bond);
  return all;
}

/** Whether a step is one Clean Up Reaction lays out: with something on both sides, or conditions. */
const isLaid = ({ roles }: Step): boolean => isStep(roles) || roles.above.length > 0 || roles.below.length > 0;

/** Does a step Clean Up Reaction would lay out (of `arrowIds`, else any) have a structure in it, one with an atom `held` says yes to? */
export function cleanUpMovesStructures(doc: Doc, m: Measure, arrowIds?: Iterable<number>, held: (atom: number) => boolean = () => true, only?: SchemeParts): boolean {
  const items = itemsOf(doc, m, only), find = itemFinder(items), ids = arrowIds ? new Set(arrowIds) : null;
  return stepsRead(doc, items).some((s) => isLaid(s) && (!ids || ids.has(s.arrow.id)) && PARTS.some((k) => (s.roles[k] ?? []).some((ref) => find(ref)?.atoms.some(held))));
}

/** The steps Clean Up Reaction would lay out with no atom that `held` says yes to, nor ending at a structure of a step that has one, as that one stays where it is: their arrows. */
export function stepsNotHeld(doc: Doc, m: Measure, held: (atom: number) => boolean): number[] {
  const items = itemsOf(doc, m), find = itemFinder(items);
  const parts = (s: Step, ks: readonly (typeof PARTS)[number][]): Item[] => ks.flatMap((k) => (s.roles[k] ?? []).map((ref) => find(ref)).filter((it): it is Item => !!it));
  let free = stepsRead(doc, items).filter(isLaid);
  const stays = new Set<Item>();
  for (let n = -1; n !== free.length;) { // bounded: free gets shorter each time
    n = free.length;
    free = free.filter((s) => {
      if (!parts(s, PARTS).some((it) => it.atoms.some(held)) && !parts(s, ['products', 'above', 'below', 'plusses']).some((it) => stays.has(it))) return true;
      for (const it of parts(s, PARTS)) stays.add(it);
      return false;
    });
  }
  return free.map((s) => s.arrow.id);
}

function planIn(doc: Doc, m: Measure, arrowIds?: Iterable<number>, extra?: PlanExtra): SchemePlan | null {
  const bond = doc.style.bondLength;
  const items = itemsOf(doc, m, extra?.only);
  const find = itemFinder(items);
  const ids = arrowIds ? new Set(arrowIds) : null;
  const all = stepsRead(doc, items);
  // (a step with an arrow, structure or text in a locked figure is left as it is: laying it out as if that moved would plan its
  // other parts for a place it never takes; the other steps are still tidied)
  const held = lockedParts(doc);
  const touchesLocked = (ref: string): boolean => {
    const it = find(ref);
    return !!it && isLockedItem(doc, held, it);
  };
  const partsOf = (roles: StepRoles, ks: readonly (typeof PARTS)[number][] = PARTS): Item[] => ks.flatMap((k) => (roles[k] ?? []).map((r) => find(r)).filter((it): it is Item => !!it));
  const laid = all.filter(isLaid);
  const skipped = new Set(laid.filter(({ arrow, roles }) => held.arrows.has(arrow.id) || PARTS.some((k) => (roles[k] ?? []).some(touchesLocked))));
  // (what a step that is left as it is has, structures and text, stays where it is: the other steps are laid out round it.
  // A step that starts from one of them keeps it as its starting material, so its arrow goes on from there; a step that
  // ends at one, or has one as its conditions, could only be laid out by moving it, so it is left as it is too, and what it
  // has stays: the steps before a locked structure, and no others)
  const fixed = new Set<Item>();
  const fix = extra?.fixStructures, stays = fix === true ? () => true : fix;
  if (stays) for (const it of items) if (it.atoms.some(stays)) fixed.add(it);
  // (a step that ends at what stays is still laid out when everything it starts from stays too: its arrow is fitted between them)
  const between = (s: Step) => partsOf(s.roles, ['reactants']).length > 0 && partsOf(s.roles, ['reactants']).every((it) => fixed.has(it)) && partsOf(s.roles, ['products']).length > 0 && partsOf(s.roles, ['products']).every((it) => fixed.has(it)) && !partsOf(s.roles, ['above', 'below', 'plusses']).some((it) => fixed.has(it));
  for (let grew = true, k = 0; grew && k <= laid.length; k++) {
    grew = false;
    for (const s of skipped) for (const it of partsOf(s.roles)) fixed.add(it);
    for (const s of laid) if (!skipped.has(s) && partsOf(s.roles, ['products', 'above', 'below', 'plusses']).some((it) => fixed.has(it)) && !between(s)) { skipped.add(s); grew = true; }
  }
  const mine = laid.filter(({ arrow }) => !ids || ids.has(arrow.id));
  if (extra && mine.some((s) => skipped.has(s))) extra.held = true;
  const steps = mine.filter((s) => !skipped.has(s));
  if (!steps.length) return null;

  const used = new Set<Item>();
  for (const { roles } of steps) for (const k of ['reactants', 'products', 'above', 'below', 'plusses'] as const) for (const ref of roles[k] ?? []) { const it = find(ref); if (it) used.add(it); }
  const labels = numbersOf(items, used, doc, bond);

  // steps in order: a step whose starting material is another's product comes after it
  const producedBy = new Map<Item, Step>();
  for (const s of steps) for (const ref of s.roles.products) { const it = find(ref); if (it && !producedBy.has(it)) producedBy.set(it, s); }
  const order: Step[] = [];
  const state = new Map<Step, number>();
  const visit = (s: Step) => {
    if (state.get(s)) return;
    state.set(s, 1);
    for (const ref of s.roles.reactants) { const p = find(ref) && producedBy.get(find(ref)!); if (p && p !== s) visit(p); }
    state.set(s, 2);
    order.push(s);
  };
  for (const s of [...steps].sort((a, b) => a.arrow.tail.x - b.arrow.tail.x || a.arrow.tail.y - b.arrow.tail.y)) visit(s);

  const plan: SchemePlan = { shifts: new Map(), arrows: new Map(), plusses: [] };
  /** Where each item's box is once moved. */
  const placed = new Map<Item, Rect>();
  const boxOf = (it: Item) => placed.get(it) ?? it.box;
  // (with the room for a box or brackets drawn round a structure, which go with it)
  const round = shapesRound(doc, items), reach = reachRound(doc, m, items, round, textBeside(doc, items, round));
  // (and for a box round the reagents of a step)
  const stepBoxes = allStepBoxes(doc, items, round);
  reachBoxes(doc, items, stepBoxes, reach);
  // (reagents written on one line with a + between them stay on it)
  const taken = new Set(all.flatMap(({ roles }) => roles.plusses ?? [])), loosePlus = items.filter((it) => it.plus && !taken.has(it.ref) && !fixed.has(it) && !isLockedItem(doc, held, it));
  const lines = (its: Item[]) => joinedByPlus(its, loosePlus, bond);
  const most = mostRoom(bond, spacing(bond).gap);
  /** Where an item is along and across an arrow, with that room along it; `across`: with this much of the room at most across it too. */
  const roomy = (f: Frame, it: Item, across?: { s1: number; s2: number }) => {
    const q = inFrame(f, boxOf(it)), room = reach.get(it.ref);
    if (!room) return q;
    const o = inFrame(f, outerBox(boxOf(it), room));
    return { t1: Math.max(o.t1, q.t1 - most), t2: Math.min(o.t2, q.t2 + most), s1: across ? Math.max(o.s1, q.s1 - across.s1) : q.s1, s2: across ? Math.min(o.s2, q.s2 + across.s2) : q.s2 };
  };
  // (what a skipped step has is placed where it is already, so a step from it goes on from there, and it never moves)
  for (const it of fixed) placed.set(it, it.box);
  // (a step that is not chosen stays as it is: the starting material of a chosen step that it ends at is already in its place,
  // so a row that goes on from it is still known to start a new row, not pulled up beside it)
  const chosen = new Set(mine), startsOf = new Set<Item>();
  for (const o of steps) for (const r of o.roles.reactants) { const it = find(r); if (it) startsOf.add(it); }
  // (an arrow that has products only, the start of a scheme, is not laid out at all: so are its products)
  for (const s of all) {
    if (skipped.has(s) || chosen.has(s)) continue;
    for (const ref of s.roles.products) {
      const it = find(ref);
      if (it && !placed.has(it) && startsOf.has(it)) placed.set(it, it.box);
    }
  }
  const move = (it: Item, d: Vec) => {
    if (fixed.has(it)) return;
    const old = plan.shifts.get(it.ref) ?? { x: 0, y: 0 };
    plan.shifts.set(it.ref, add(old, d));
    const b = boxOf(it);
    placed.set(it, { x1: b.x1 + d.x, y1: b.y1 + d.y, x2: b.x2 + d.x, y2: b.y2 + d.y });
    for (const l of labels.get(it) ?? []) move(l, d);
  };
  const sp = spacing(bond);
  const g = sp.gap, pg = sp.plus;
  /**
   * Where a group sits across the arrow (s in the frame) by its structure's own focal point, so
   * compounds that share a core keep the core on the arrow's line; null: by the group's box.
   */
  const focalS = (gr: Item[], fr: Frame): number | null => {
    const its = gr.filter((it) => it.atoms.length);
    const p = its.length === 1 ? focalPoint(doc, its[0].atoms) : null;
    return p ? dot(sub(add(p, plan.shifts.get(its[0].ref) ?? { x: 0, y: 0 }), fr.tail), fr.n) : null;
  };
  const plusSize = plusBox(doc, m);

  // each arrow's own length (fitted to its conditions), and the length the arrows pointing the same
  // way are all given: the longest of them, so a scheme's arrows match
  const own = new Map<Step, number>();
  const longest = new Map<string, number>();
  // (resonance arrows match each other, not the reaction arrows)
  const way = (f: Frame, s: Step) => (f.u.x % 1 === 0 && f.u.y % 1 === 0 ? `${f.u.x},${f.u.y}${s.plain ? ` ${arrowLook(s.arrow)}` : ''}` : `arrow ${s.arrow.id}`);
  for (const s of order) {
    const f = straighten(arrowFrame(s.arrow));
    const len = ownLength(s, f, find, roomy, lines, bond, sp.minArrow);
    own.set(s, len);
    longest.set(way(f, s), Math.max(longest.get(way(f, s)) ?? 0, len));
  }
  /** Where the first row of each scheme starts across the page (by its first step): its later rows start there too. */
  const rowStart = new Map<Step, number>();
  /** The first step of the scheme each step laid out so far is in. */
  const firstOf = new Map<Step, Step>();

  for (const st of order) {
    const { arrow, roles } = st;
    let f = straighten(arrowFrame(arrow));
    const R = uniq(roles.reactants.map(find));
    const P = uniq(roles.products.map(find));
    const A = uniq(roles.above.map(find)), below = uniq(roles.below.map(find));
    // the Results line (yield, ee) goes under the rest of the text below
    const isResults = (it: Item) => it.caption !== undefined && !!doc.captions.get(it.caption)?.results;
    const B = below.filter((it) => !isResults(it)), RS = below.filter(isResults);
    const capsOf = (its: Item[]) => its.flatMap((it) => (it.caption !== undefined && doc.captions.get(it.caption) ? [doc.captions.get(it.caption)!] : []));
    // the + signs of each side: a product-side one never goes between the starting materials
    const plusAll = uniq((roles.plusses ?? []).map(find));
    const plusMid = (it: Item) => { const q = inFrame(f, boxOf(it)); return (q.t1 + q.t2) / 2; };
    const plusPools = { reactants: plusAll.filter((it) => plusMid(it) < f.length / 2), products: plusAll.filter((it) => plusMid(it) >= f.length / 2) };
    // (along the arrow with what is drawn round each structure; across it by the structure itself, which is what lines up, unless `across` says how much of the room is taken there)
    const span = (its: Item[], across?: { s1: number; s2: number }) => {
      let t1 = Infinity, t2 = -Infinity, s1 = Infinity, s2 = -Infinity;
      for (const it of its) { const q = roomy(f, it, across); t1 = Math.min(t1, q.t1); t2 = Math.max(t2, q.t2); s1 = Math.min(s1, q.s1); s2 = Math.max(s2, q.s2); }
      return { t1, t2, s1, s2 };
    };
    // the starting material nearest the arrow (or one already placed by an earlier step) stays put
    const groupsR = clusters(R.sort((a, b) => inFrame(f, boxOf(b)).t2 - inFrame(f, boxOf(a)).t2), boxOf, f, 0.6 * bond);
    const anchor = groupsR.find((gr) => gr.some((it) => placed.has(it))) ?? groupsR[0];
    // (a step goes on from the scheme that made its starting material)
    const from = (anchor ?? R).map((it) => producedBy.get(it)).find((s) => s && firstOf.has(s));
    const first = from ? firstOf.get(from)! : st;
    firstOf.set(st, first);
    const start0 = rowStart.get(first);
    // a step that goes on from the end of the row above starts a new row: it stays on its own line
    let wrapped = false;
    if (anchor) {
      const q = span(anchor);
      wrapped = anchor.some((it) => placed.has(it)) && q.t1 > -0.25 * bond && Math.abs((q.s1 + q.s2) / 2) > bond;
      // (one placed by an earlier step that isn't the nearest stays put, and the nearer ones go
      // between it and the arrow, with their + signs: room is left for them)
      let ahead = 0;
      const ai = groupsR.indexOf(anchor);
      if (!wrapped && ai > 0 && anchor.some((it) => placed.has(it))) {
        for (let i = 0; i < ai; i++) {
          const r = span(groupsR[i]), plus = plusPools.reactants[i];
          const pw = plus ? span([plus]).t2 - span([plus]).t1 : plusSize.w;
          ahead += r.t2 - r.t1 + 2 * pg + pw;
        }
      }
      if (!wrapped) f = { ...f, tail: at(f, q.t2 + ahead + g, focalS(anchor, f) ?? (q.s1 + q.s2) / 2) };
      else if (start0 !== undefined && f.u.x === 1 && f.u.y === 0) f = { ...f, tail: { x: start0, y: f.tail.y } };
    }
    // (between structures that stay: the arrow runs from the first to the last of them, as far as its text allows, else it stays as drawn)
    let pinnedL: number | null = null;
    if (P.length && P.every((it) => fixed.has(it)) && anchor && R.every((it) => fixed.has(it))) {
      pinnedL = span(P).t1 - g;
      if (pinnedL < own.get(st)!) continue;
      // (a product or starting material that lies off the arrow's line, further than one may, is not this arrow's to reach: it stays as drawn)
      const lane = ROLE_LIMITS.lane * bond;
      // (what a row that goes on from the end of the row above starts from is up there)
      if ([...P, ...(wrapped ? R.filter((it) => !anchor.includes(it)) : R)].some((it) => { const q = span([it]); return q.s1 > lane || q.s2 < -lane; })) continue;
    }
    // the arrow fits its conditions, and matches the scheme's other arrows
    let widest = 0;
    for (const line of [...lines(A), ...lines(below)]) { const q = span(line); widest = Math.max(widest, q.t2 - q.t1); }
    const headLen = arrow.headStyle !== 'none' || arrow.tailStyle !== 'none' ? arrow.headLength : 0;
    const L = pinnedL ?? (schemePrefs.sameLength ? longest.get(way(f, st))! : own.get(st)!);
    // conditions stay centred on a lengthened arrow
    const slack = schemePrefs.fit ? (L - own.get(st)!) / 2 : 0;

    const lineUp = (groups: Item[][], start: number, dir: 1 | -1, role: 'reactants' | 'products') => {
      let cursor = start;
      groups.forEach((gr, i) => {
        const q = span(gr);
        // (a group that cannot move is where it is: its + sign goes midway between it and the one before, and the line goes on from its real edge)
        const stays = gr.every((it) => fixed.has(it));
        if (i > 0) {
          const plus = plusPools[role].shift();
          const mid = stays ? (cursor + (dir > 0 ? q.t1 : q.t2)) / 2 : null;
          if (plus) {
            const pq = span([plus]);
            const want = mid !== null ? mid - (pq.t1 + pq.t2) / 2 : dir > 0 ? cursor + pg - pq.t1 : cursor - pg - pq.t2;
            moveIn(plus, want, -(pq.s1 + pq.s2) / 2);
            cursor = dir > 0 ? cursor + pg + (pq.t2 - pq.t1) + pg : cursor - pg - (pq.t2 - pq.t1) - pg;
          } else {
            const w = plusSize.w;
            const c = mid ?? (dir > 0 ? cursor + pg + w / 2 : cursor - pg - w / 2);
            plan.plusses.push({ arrow: arrow.id, at: at(f, c, 0), role });
            cursor = dir > 0 ? cursor + 2 * pg + w : cursor - 2 * pg - w;
          }
        }
        if (gr === anchor) { cursor = q.t1; return; }
        if (stays || (gr.some((it) => placed.has(it)) && role === 'products')) { cursor = dir > 0 ? q.t2 : q.t1; return; }
        const dt = dir > 0 ? cursor - q.t1 : cursor - q.t2;
        const ds = -(focalS(gr, f) ?? (q.s1 + q.s2) / 2);
        for (const it of gr) moveIn(it, dt, ds);
        cursor = dir > 0 ? q.t2 + dt : q.t1 + dt;
      });
    };
    const moveIn = (it: Item, dt: number, ds: number) => move(it, add(mul(f.u, dt), mul(f.n, ds)));

    lineUp(wrapped ? groupsR.filter((gr) => gr !== anchor) : groupsR, -g, -1, 'reactants');
    // (the row's own starting materials: a wrapped step's anchor is the end of the row above, not where this row starts)
    if (start0 === undefined && f.u.x === 1 && f.u.y === 0) {
      const here = wrapped && anchor ? R.filter((it) => !anchor.includes(it)) : R;
      rowStart.set(first, here.length ? minOf(here.map((it) => boxOf(it).x1)) : f.tail.x);
    }
    const groupsP = clusters(P.sort((a, b) => inFrame(f, boxOf(a)).t1 - inFrame(f, boxOf(b)).t1), boxOf, f, 0.6 * bond);
    lineUp(groupsP, L + g, 1, 'products');

    // conditions: stacked from the arrow outwards, each centred along it
    const stackUp = (its: Item[], side: 'above' | 'below' | 'results', from: number): number => {
      const sign = side === 'above' ? 1 : -1;
      let cursor = from;
      const caps = capsOf(its);
      const how = alignFor(arrow, side, caps, schemePrefs);
      const j = justifyFor(arrow, side, caps, schemePrefs);
      if (j) for (const c of caps) if (c.justify !== j) (plan.justify ??= new Map()).set(c.id, j);
      const near = (its: Item[]) => { const q = span(its); return sign > 0 ? q.s1 : -q.s2; };
      // (the room is no more than lets each still be read as over or under this arrow)
      const past = mostStackRoom(bond, Math.max(sp.stack, sp.results));
      let before = from;
      const stack = lines(its).sort((a, b) => near(a) - near(b));
      // (a box round several has its room at the first and the last of them, not between them)
      const rows = stepBoxes.map(({ holds }) => stack.flatMap((line, i) => (line.some((it) => holds.includes(it.ref)) ? [i] : [])));
      for (const [i, line] of stack.entries()) {
        const nearest = rows.some((of) => of.includes(i) && of[0] < i) ? 0 : mostStackRoom(bond, before), farthest = rows.some((of) => of.includes(i) && of[of.length - 1] > i) ? 0 : past;
        const q = span(line, sign > 0 ? { s1: nearest, s2: farthest } : { s1: farthest, s2: nearest }), bare = span(line);
        const dt = lineStart(q.t2 - q.t1, widest, L, headLen, bond, schemePrefs, side, how) + slack - q.t1;
        const ds = sign > 0 ? cursor - q.s1 : -cursor - q.s2;
        for (const it of line) moveIn(it, dt, ds);
        cursor += q.s2 - q.s1 + sp.stack;
        before = sp.stack + (sign > 0 ? q.s2 - bare.s2 : bare.s1 - q.s1);
      }
      return cursor - sp.stack;
    };
    stackUp(A, 'above', textGapOn(sp, 'above'));
    const belowEnd = B.length ? stackUp(B, 'below', textGapOn(sp, 'below')) : textGapOn(sp, 'below') - sp.results;
    // (never closer to the arrow than the least Results distance: a yield alone stays clear of it)
    stackUp(RS, 'results', Math.max(belowEnd + sp.results, resultsFloor(doc, schemePrefs)));

    const fwd = arrow.headStyle !== 'none' || arrow.tailStyle === 'none';
    const start = f.tail, end = at(f, L, 0);
    // (no + signs: none listed, as the drawing keeps it, so a tidy scheme reads as unchanged)
    const { plusses: had, ...bare } = roles;
    const step: StepRoles = had?.length ? { ...bare, plusses: [...had] } : bare;
    plan.arrows.set(arrow.id, st.plain ? { tail: fwd ? start : end, head: fwd ? end : start, step, plain: true } : { tail: fwd ? start : end, head: fwd ? end : start, step });
  }
  // nothing moved and nothing to add: already tidy
  const moved = [...plan.shifts.values()].some((d) => Math.hypot(d.x, d.y) > 0.01);
  const reshaped = [...plan.arrows].some(([id, a]) => {
    const r = doc.arrows.get(id)!;
    return Math.hypot(r.tail.x - a.tail.x, r.tail.y - a.tail.y) > 0.01 || Math.hypot(r.head.x - a.head.x, r.head.y - a.head.y) > 0.01;
  });
  if (!moved && !reshaped && !plan.plusses.length && !plan.justify?.size) {
    // still record the roles, so ChemDraw and later clean-ups know them
    return [...plan.arrows].some(([id, a]) => !a.plain && JSON.stringify(doc.arrows.get(id)!.step) !== JSON.stringify(a.step)) ? plan : null;
  }
  return plan;
}

/** Which plain arrows are alike, so their lengths match: resonance, retrosynthetic, or others. */
const arrowLook = (r: Arrow) => (r.shaftSpacing ? 'retro' : r.headStyle !== 'none' && r.tailStyle !== 'none' ? 'resonance' : 'plain');

/** How long a step's arrow is on its own: fitted to its conditions, or (not fitting) as drawn. */
function ownLength(s: Step, f: Frame, find: (ref: string) => Item | undefined, roomy: (f: Frame, it: Item) => { t1: number; t2: number }, lines: (its: Item[]) => Item[][], bond: number, minArrow: number): number {
  if (!schemePrefs.fit) return Math.max(f.length, minArrow);
  let widest = 0;
  for (const refs of [s.roles.above, s.roles.below]) for (const line of lines(uniq(refs.map(find)))) {
    const qs = line.map((it) => roomy(f, it));
    widest = Math.max(widest, Math.max(...qs.map((q) => q.t2)) - Math.min(...qs.map((q) => q.t1)));
  }
  const headLen = s.arrow.headStyle !== 'none' || s.arrow.tailStyle !== 'none' ? s.arrow.headLength : 0;
  return fittedLength(widest, headLen, bond);
}

const uniq = (xs: (Item | undefined)[]): Item[] => [...new Set(xs.filter((x): x is Item => !!x))];

/** Items that touch (a salt's ions) stay together as one group. */
function clusters(its: Item[], boxOf: (it: Item) => Rect, f: Frame, touch: number): Item[][] {
  const out: Item[][] = [];
  for (const it of its) {
    const q = inFrame(f, boxOf(it));
    const last = out[out.length - 1];
    const prev = last && inFrame(f, boxOf(last[last.length - 1]));
    if (prev && Math.max(0, q.t1 - prev.t2, prev.t1 - q.t2) <= touch && Math.max(0, q.s1 - prev.s2, prev.s1 - q.s2) <= touch) last.push(it);
    else out.push([it]);
  }
  return out;
}

/** Size of a + sign in the drawing's caption style. */
function plusBox(_doc: Doc, m: Measure): { w: number; h: number } {
  const b = m.captionBox({ id: -1, x: 0, y: 0, runs: [{ text: '+' }], justify: 'left' });
  return { w: b.x2 - b.x1, h: b.y2 - b.y1 };
}

/** Carry out a plan (inside one undoable step). */
export function applySchemePlan(doc: Doc, m: Measure, plan: SchemePlan, label = 'Clean Up Reaction'): void {
  doc.edit(label, () => {
    const items = schemeItems(doc, m);
    const find = itemFinder(items);
    // (a locked figure's structures, text and arrows stay where they are, whatever the plan makes of the rest)
    const locked = lockedParts(doc);
    // (a structure's repeat brackets move with it, and so does a box or a pair of brackets drawn round it; outside review of #1285)
    const move = structureMover(doc), round = shapesRound(doc, items), beside = textBeside(doc, items, round);
    const moveBoxes = stepBoxMover(doc, items, round);
    for (const [ref, d] of plan.shifts) {
      if (Math.hypot(d.x, d.y) < 1e-9) continue;
      const it = find(ref);
      if (!it || isLockedItem(doc, locked, it)) continue;
      moveShapesRound(doc, round, it, d);
      moveTextBeside(doc, beside, it, d, (ref) => plan.shifts.has(ref) || locked.captions.has(Number(ref.slice(1))));
      if (it.atoms.length) move(it.atoms, d, () => atomsShiftedBy(find, plan.shifts, d));
      else if (it.caption !== undefined) { const c = doc.captions.get(it.caption)!; doc.updateCaption(c.id, { x: c.x + d.x, y: c.y + d.y }); }
      else if (it.shape !== undefined) moveItemShape(doc, it.shape, d, atomsShiftedBy(find, plan.shifts, d));
    }
    moveBoxes(plan.shifts, (it) => isLockedItem(doc, locked, it));
    for (const [id, j] of plan.justify ?? []) if (doc.captions.has(id)) doc.updateCaption(id, { justify: j });
    const added = new Map<number, string[]>();
    for (const p of plan.plusses) {
      const c = doc.addCaption({ x: 0, y: 0, runs: [{ text: '+' }], justify: 'left' });
      const b = m.captionBox(c);
      doc.updateCaption(c.id, { x: p.at.x - (b.x1 + b.x2) / 2, y: p.at.y - (b.y1 + b.y2) / 2 });
      added.set(p.arrow, [...(added.get(p.arrow) ?? []), 'c' + c.id]);
    }
    for (const [id, a] of plan.arrows) {
      if (locked.arrows.has(id)) continue;
      const plusses = [...(a.step.plusses ?? []), ...(added.get(id) ?? [])];
      const { plusses: _, ...rest } = a.step;
      const step: StepRoles = plusses.length ? { ...rest, plusses } : rest;
      // (a plain arrow keeps no roles: it is not a reaction step)
      const patch: Partial<Arrow> = a.plain ? { tail: a.tail, head: a.head } : { tail: a.tail, head: a.head, step };
      if (a.sweep !== undefined) patch.sweep = a.sweep;
      doc.updateArrow(id, patch);
    }
  });
}
