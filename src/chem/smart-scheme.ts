// Smart Schemes: a reaction scheme or a catalytic cycle kept as one object, like SmartArt. The
// scheme's structures, text and arrows stay ordinary things on the page; an invisible frame round
// them holds how the scheme is laid out (in a line, in rows, as a snake, down the page, or round a
// cycle). Its species are its slots, in the order the arrows join them, read afresh from the
// arrows' roles each time, so a Smart Scheme saved to a file and opened again (where every id
// changes) is still the same scheme.
//
// Slots can be added, taken out and put in another order; each time the arrows are joined up
// again and the scheme is laid out again, the conditions going with their arrows. A species moved
// by hand keeps its new place, and the arrows to and from it follow it.

import { minOf } from '../io/min-max';
import { scaleInBox, type Arrow, type Caption, type Doc, type Entity, type Frame, type StepRoles, type TextRun } from '../model';
import { add, arcCenter, cross, dist, dot, inPolygon, mul, sub, type Rect, type Vec } from '../geom';
import { newArrowSizes, scaleOwnLabels, scaleOwnWidths } from '../style';
import { chemRuns } from '../text/chemtext';
import { plainText } from '../richtext';
import { frameBox, frameMembers } from '../editor/frames';
import type { Measure, Selection } from '../editor/arrange';
import { applyArrange, forwardHeads, planArrange, readScheme, schemeNet, schemeTree, type ArrangePlan, type Scope } from './scheme-arrange';
import { crowdedLinks, type NetJoin } from './cycle-net';
import { boxesRoundStep, carryStepBox, joinedByPlus, maybeBoxed, moveShapesRound, moveShapesRoundAll, stepBoxMover, moveTextBeside, shapesRound, textBeside, type StepBox } from './scheme-shapes';
import { arrowFrame, atomsOf, inFrame, moveItemShape, reactionSteps, schemeItems, type Item } from './reaction';
import { arrowTextRefs, labelsOf, prefsOf, spacing } from './scheme-layout';
import { cleanFormat, formatDefaults, formatPrefs, restyleSmart, SIZE_FORMAT, SPACING_FORMAT, styledRuns, type SmartFormat } from './smart-format';
import { arrowMid, bezPathAt, shapeCorners } from '../objects';
import { bezFrom, pathPoints } from '../arrow-path';
import { alongCurve, cycleCurves, fitEllipse, ontoEllipse, placesOn, type Ellipse } from './cycle-path';
import { fullName, shortName } from './step-names';
import { moveItem, repeatBracketsOf, structureMover, structureRemover, type StructureRemover } from './move-structure';
import { nudgeOver } from './atom-place';

export type SmartLayout = 'line' | 'rows' | 'snake' | 'down' | 'tree' | 'cycle';

export const SMART_LAYOUTS: { id: SmartLayout; name: string; tip: string }[] = [
  { id: 'line', name: 'Line', tip: 'Every step in one line, left to right. Branches run below and above it' },
  { id: 'rows', name: 'Rows', tip: 'Steps in rows, each row starting again on the left' },
  { id: 'snake', name: 'Snake', tip: 'Steps in rows, every other row running back' },
  { id: 'down', name: 'Down', tip: 'Every step down the page. Branches run beside it' },
  { id: 'tree', name: 'Tree', tip: 'Branches fan out in columns: one species leading to several, or several coming together' },
  { id: 'cycle', name: 'Cycle', tip: 'Around a catalytic cycle, the last step back to the first species. A cycle can have several loops and species off it' },
];

/** How a Smart Scheme is laid out, kept on its frame. */
export interface SmartData {
  layout: SmartLayout;
  /** Rows and snake: steps in each row. */
  perRow?: number;
  /** Cycle: round anticlockwise (clockwise when not set). */
  anticlockwise?: boolean;
  /** Cycle: what comes in and goes out on small curved arrows. */
  reagentArrows?: boolean;
  /**
   * Laid out by hand (a scheme that branches): its slots can be retyped and its arrows follow its
   * species, but it isn't laid out again by itself. A cycle of several loops is not: whatever this
   * says (files from before loops were read from the arrows say it), it is laid out as its loops.
   */
  free?: boolean;
  /** Its own font, text sizes, arrows and spacing (from the gear on its species list); unset parts follow the drawing style. */
  fmt?: SmartFormat;
  /**
   * Cycle: the text boxes (by id) given a "+" or "−" mark by the scheme, at a step crowded by another
   * loop. Only these are unmarked again, so a "− 78 °C" typed by hand keeps its sign.
   */
  marked?: number[];
}

/** One species of the scheme: what it holds and where it is. */
export interface Slot {
  items: Item[];
  /** Compound numbers and labels beside it, which go where it goes. */
  labels: Item[];
  box: Rect;
  /** Its text, when it is one text box and no structure (the species list lets it be typed). */
  caption?: number;
  /** Its dashed box, when it is waiting for a structure to be drawn or pasted in. */
  holder?: number;
}

/** One step: its arrow, the slots it joins (by index) and its conditions. */
export interface SmartLink {
  arrow: Arrow;
  from: number;
  to: number;
  above: Item[];
  below: Item[];
  inside: Item[];
  plusses: Item[];
}

/**
 * A cycle of more than one loop, or with species off it: the loops its steps make, how each is
 * joined to one before it, and its branches. Species are named by their slot, steps by their
 * place in `links`.
 */
export interface SmartNet {
  /** `own`: the species that are this loop's (not the ones it shares with the loop it joins). */
  loops: { slots: number[]; links: number[]; own: number[] }[];
  /** One for each loop after the first: `node` and `path` are slots, `a` and `b` steps. */
  joins: NetJoin[];
  /** Species off the cycle, in a row leading away from slot `at`. */
  tails: { at: number; slots: number[]; links: number[] }[];
}

/**
 * A scheme that branches (and never comes back on itself): its main route first, then each
 * branch followed by its own. Species are named by their slot, steps by their place in `links`.
 */
export interface SmartTree {
  /**
   * `slots` in the order the arrows go, `links[k]` the step from `slots[k]` to `slots[k + 1]`. A
   * branch hangs from run `parent` at slot `at`, joined by step `via`: leading `out` of it or `in` to it.
   */
  runs: { slots: number[]; links: number[]; parent?: number; at?: number; via?: number; dir?: 'out' | 'in' }[];
  /** Steps between two species that are both on a route already. */
  extra: number[];
}

export interface SmartRead {
  slots: Slot[];
  /** The steps in order: link k goes from slot k to slot k + 1 (a closed cycle's last back to slot 0). */
  links: SmartLink[];
  closed: boolean;
  /** The steps join the species in one line or loop. */
  chain: boolean;
  /** Set when the steps make several loops, or a loop with branches (never with `chain`). */
  net?: SmartNet;
  /** Set when the steps branch without making a loop (never with `chain` or `net`). */
  tree?: SmartTree;
}

/** How a Smart Scheme is laid out: what its data says, but several loops are always a cycle. */
export function smartLayoutOf(data: SmartData, read: SmartRead | null): SmartLayout {
  if (read?.net) return 'cycle';
  // one that branches goes in a line, down the page or as a tree
  return read?.tree && !TREE_LAYOUTS.has(data.layout) ? 'line' : data.layout;
}

/** The layouts a scheme that branches can have. */
const TREE_LAYOUTS = new Set<SmartLayout>(['line', 'down', 'tree']);

/** Whether a layout can take this scheme (several loops only go round a cycle; one that branches not in rows or round one). */
export function layoutFits(layout: SmartLayout, read: SmartRead | null): boolean {
  if (read?.net) return layout === 'cycle';
  if (read?.tree) return TREE_LAYOUTS.has(layout);
  return true;
}

/** Whether a Smart Scheme keeps the layout it was given by hand (one whose steps make no line, loops or branches that can be laid out). */
export function smartIsFree(data: SmartData, read: SmartRead | null): boolean {
  return !!data.free && !read?.net && !read?.tree;
}

const LAYOUT_IDS = new Set<string>(SMART_LAYOUTS.map((l) => l.id));

/** A Smart Scheme's data from a file: null unless it is sensible. */
export function cleanSmart(raw: unknown): SmartData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.layout !== 'string' || !LAYOUT_IDS.has(r.layout)) return null;
  const out: SmartData = { layout: r.layout as SmartLayout };
  if (typeof r.perRow === 'number' && r.perRow >= 1 && r.perRow <= 20) out.perRow = Math.round(r.perRow);
  if (r.anticlockwise === true) out.anticlockwise = true;
  if (r.reagentArrows === true) out.reagentArrows = true;
  if (r.free === true) out.free = true;
  const fmt = cleanFormat(r.fmt);
  if (fmt) out.fmt = fmt;
  if (Array.isArray(r.marked)) {
    const ids = r.marked.filter((x): x is number => Number.isSafeInteger(x) && (x as number) > 0).slice(0, 10000);
    if (ids.length) out.marked = [...new Set(ids)];
  }
  return out;
}

/** The Smart Scheme a thing belongs to (its frame's id), if any. */
export function smartFrameOf(doc: Doc, kind: 'atom' | 'bond' | 'caption' | 'arrow' | 'shape', id: number): number | null {
  if (kind === 'shape' && doc.shapes.get(id)?.smart) return id;
  for (const s of doc.shapes.values()) {
    if (!s.smart || !s.frame) continue;
    const f = s.frame;
    if (kind === 'caption' && f.captions.includes(id)) return s.id;
    if (kind === 'arrow' && f.arrows.includes(id)) return s.id;
    if (kind === 'shape' && f.shapes.includes(id)) return s.id;
    if (kind === 'atom' || kind === 'bond') {
      const atom = kind === 'atom' ? id : doc.bonds.get(id)?.a1;
      if (atom === undefined) continue;
      if (f.atoms.includes(atom)) return s.id;
      // (each structure of the frame walked once: it keeps every atom that was selected, not one per structure)
      const seen = new Set<number>();
      for (const a of f.atoms) {
        if (seen.has(a) || !doc.atoms.has(a)) continue;
        const frag = doc.fragmentOf(a);
        if (frag.has(atom)) return s.id;
        for (const x of frag) seen.add(x);
      }
    }
  }
  return null;
}

function scopeOf(doc: Doc, f: Frame): Scope {
  const m = frameMembers(doc, f);
  return { atoms: m.atoms, captions: m.captions, arrows: m.arrows, shapes: m.shapes };
}

/** Read a Smart Scheme: its slots in order and the steps between them. */
export function readSmart(doc: Doc, m: Measure, frameId: number): SmartRead | null {
  const s = doc.shapes.get(frameId);
  if (!s?.smart || !s.frame) return null;
  const scope = scopeOf(doc, s.frame);
  if (!scope.atoms.size && !scope.captions.size && !scope.arrows.size && !scope.shapes.size) return null;
  return readSlots(doc, m, scope, flowOf(s.smart));
}

/**
 * Whether laying out a Smart Scheme could move a structure: one it lists, or one its steps take part with that it
 * doesn't (a scheme made from an arrow alone, the structures round it not picked). `held`: only a structure with an atom it says yes to.
 */
export function smartHoldsStructures(doc: Doc, m: Measure, frameId: number, held: (atom: number) => boolean = () => true): boolean {
  const f = doc.shapes.get(frameId)?.frame;
  if (!f) return false;
  if ([...frameMembers(doc, f).atoms].some(held)) return true;
  if (!doc.atoms.size) return false;
  const read = readSmart(doc, m, frameId);
  return !!read && [...read.slots.flatMap((s) => s.items), ...read.links.flatMap((l) => [...l.above, ...l.below, ...l.inside])].some((it) => it.atoms.some(held));
}

/** The way a Smart Scheme that branches runs, by its layout: across the page or down it (not known for one laid out by hand, or in rows or round a cycle). */
function flowOf(data: SmartData): Vec | undefined {
  if (data.free) return undefined;
  return data.layout === 'down' ? { x: 0, y: 1 } : data.layout === 'line' || data.layout === 'tree' ? { x: 1, y: 0 } : undefined;
}

/** Any scheme (the arrows and species in `scope`, or the whole drawing when it is empty) read as slots in arrow order, as a Smart Scheme's are. */
export function readSlots(doc: Doc, m: Measure, scope: Scope, flow?: Vec): SmartRead | null {
  const sh = readScheme(doc, m, scope);
  // several loops, or a loop with branches: its species in loop order
  const found = sh.path ? null : schemeNet(sh);
  // ... or a main route with branches: the main route's species first, then each branch's
  const tree = sh.path || found || sh.links.some((l) => !l.arrow) ? null : schemeTree(sh, flow);
  const order = sh.path ?? found?.net.order ?? tree?.order ?? sh.nodes.map((_, i) => i);
  const at = new Map(order.map((n, i) => [n, i]));
  const slots: Slot[] = order.map((n) => {
    const node = sh.nodes[n];
    const items = node.items.filter((it) => !it.plus);
    const labels = items.flatMap((it) => sh.labels.get(it) ?? []);
    const only = items.length === 1 && items[0].caption !== undefined ? items[0].caption : undefined;
    const holder = items.length === 1 && items[0].shape !== undefined && doc.shapes.get(items[0].shape)?.holder ? items[0].shape : undefined;
    return { items, labels, box: node.box, ...(only !== undefined ? { caption: only } : {}), ...(holder !== undefined ? { holder } : {}) };
  });
  const got: { link: SmartLink; from: number }[] = [];
  sh.links.forEach((l, i) => {
    if (!l.arrow) return;
    const from = at.get(l.from), to = at.get(l.to);
    if (from === undefined || to === undefined) return;
    got.push({ link: { arrow: l.arrow, from, to, above: l.above, below: l.below, inside: l.inside, plusses: l.plusses }, from: i });
  });
  got.sort((a, b) => a.link.from - b.link.from || a.from - b.from);
  const links = got.map((g) => g.link);
  const chain = !!sh.path && links.every((l, i) => l.from === i && l.to === (i + 1) % slots.length);
  const linkAt = new Map(got.map((g, k) => [g.from, k]));
  const sl = (n: number) => at.get(n)!, lk = (i: number) => linkAt.get(i)!;
  if (tree) {
    const runs = tree.runs.map((r) => ({
      slots: r.nodes.map(sl), links: r.links.map(lk),
      ...(r.parent !== undefined ? { parent: r.parent, at: sl(r.at!), via: lk(r.via!), dir: r.dir! } : {}),
    }));
    return { slots, links, closed: false, chain: false, tree: { runs, extra: tree.extra.map(lk) } };
  }
  if (!found) return { slots, links, closed: sh.closed, chain };
  const net = found.net;
  const joins = net.joins.map((j): NetJoin => (j.kind === 'share' ? { ...j, node: sl(j.node) } : j.kind === 'fused' ? { ...j, path: j.path.map(sl) } : j.kind === 'mesh' ? { ...j, a: lk(j.a), b: lk(j.b) } : j));
  const loops = net.loops.map((lp, i) => {
    const j = joins.find((x) => x.child === i);
    const theirs = j?.kind === 'share' ? [j.node] : j?.kind === 'fused' ? j.path : [];
    const mine = lp.nodes.map(sl);
    return { slots: mine, links: lp.links.map(lk), own: mine.filter((x) => !theirs.includes(x)) };
  });
  return { slots, links, closed: false, chain: false, net: { loops, joins, tails: net.tails.map((t) => ({ at: sl(t.at), slots: t.nodes.map(sl), links: t.links.map(lk) })) } };
}

/** A slot's name, for the species list: its text, or what kind of thing it is. */
export function slotName(doc: Doc, slot: Slot): string {
  if (slot.caption !== undefined) return plainText(doc.captions.get(slot.caption)?.runs ?? []);
  if (slot.holder !== undefined) return 'Structure: draw or paste in the box';
  const atoms = slot.items.filter((it) => it.atoms.length).length;
  const pics = slot.items.filter((it) => it.shape !== undefined).length;
  const texts = slot.items.filter((it) => it.caption !== undefined).map((it) => plainText(doc.captions.get(it.caption!)?.runs ?? []));
  const parts: string[] = [];
  if (atoms) parts.push(atoms > 1 ? `${atoms} structures` : 'Structure');
  if (pics) parts.push(pics > 1 ? `${pics} pictures` : 'Picture');
  parts.push(...texts);
  return parts.join(' + ') || '…';
}

/**
 * Caption runs as the text typed in the species list: subscripts and superscripts written with
 * _ and ^ (as the ready-made cycles are written), formula digits left plain where they drop
 * by themselves.
 */
export function runsMarkup(runs: TextRun[]): string {
  const explicit = runs.map((r) => (r.sub ? `_{${r.text}}` : r.sup ? `^{${r.text}}` : r.text)).join('');
  const plain = runs.map((r) => (r.sub && /^\d+$/.test(r.text) ? r.text : r.sub ? `_{${r.text}}` : r.sup ? `^{${r.text}}` : r.text)).join('');
  const same = (a: { text: string; sub?: boolean; sup?: boolean }[], b: TextRun[]) => {
    const flat = (xs: { text: string; sub?: boolean; sup?: boolean }[]) => xs.flatMap((x) => [...x.text].map((ch) => `${ch}${x.sub ? 'b' : x.sup ? 'p' : ''}`)).join('|');
    return flat(a) === flat(b);
  };
  const tidy = (t: string) => t.replace(/_\{(.)\}/g, '_$1').replace(/\^\{(.)\}/g, '^$1');
  if (same(chemRuns(tidy(plain)), runs)) return tidy(plain);
  if (same(chemRuns(plain), runs)) return plain;
  return explicit;
}

/** Text typed in the species list as caption runs (keeping the font, size and colour of `like`). */
export function markupRuns(text: string, like?: TextRun): TextRun[] {
  return partsRuns(chemRuns(text), like);
}

/** Pieces of text, each plain, subscript or superscript, as caption runs (keeping the font, size and colour of `like`). */
export type TextPart = { text: string; sub?: boolean; sup?: boolean; bold?: boolean; italic?: boolean; underline?: boolean };
/**
 * Pieces as runs in the look of `like` (the text's first run). With `ownLooks`, bold, italic and
 * underline come with each piece (the n of n-BuLi in italics, typed in the Smart Scheme pane),
 * not from the first run.
 */
export function partsRuns(parts: TextPart[], like?: TextRun, ownLooks = false): TextRun[] {
  const base: Partial<TextRun> = like ? { ...like } : {};
  delete base.sub; delete base.sup; delete base.text; delete base.formula;
  if (ownLooks) { delete base.bold; delete base.italic; delete base.underline; }
  const out = parts.filter((p) => p.text).map((p) => ({ ...base, text: p.text, ...(p.sub ? { sub: true } : p.sup ? { sup: true } : {}), ...(p.bold ? { bold: true } : {}), ...(p.italic ? { italic: true } : {}), ...(p.underline ? { underline: true } : {}) }) as TextRun);
  return out.length ? out : [{ ...base, text: '' } as TextRun];
}

const partsPlain = (parts: TextPart[]) => parts.map((p) => p.text).join('');

/**
 * Short compound IDs, such as 2a, 3′, (±)-4, S1, B and iv: a number with letters round it, one
 * letter, or a Roman numeral up to xxxix (not a word such as rt, THF or Boc).
 */
const COMPOUND_NUMBER = /^(?:\([^()]{1,3}\)-|ent-)?(?:[a-z]*\d+[a-z]*|[a-z]|(?=[ivx]{2})x{0,3}(?:ix|iv|v?i{0,3}))['′″]*$/i;

/** Put a new Smart Scheme round the selection. Returns the frame's id, or null when there is no scheme there. Call inside an edit. */
export function makeSmart(doc: Doc, m: Measure, sel: Selection, data?: Partial<SmartData>): number | null {
  const f: Frame = {
    atoms: [...sel.atoms], captions: [...sel.captions], arrows: [...sel.arrows],
    shapes: [...sel.shapes].filter((id) => !doc.shapes.get(id)?.frame), padX: 0, padY: 0, fit: true,
  };
  // a selected structure's compound number (a short caption just under it, or an ID label tied to
  // it) goes with it, picked or not, as Catalytic Cycle takes it, unless another frame has it
  if (f.atoms.length) {
    const atoms = new Set(f.atoms), caps = new Set(f.captions);
    for (const sh of doc.shapes.values()) if (sh.frame) for (const c of sh.frame.captions) caps.add(c);
    const items = schemeItems(doc, m), bond = doc.style.bondLength;
    // (nor a short caption an arrow elsewhere holds or reads as its text: it stays with that arrow)
    const arrowText = arrowTextRefs(items, doc, bond);
    for (const [st, ls] of labelsOf(items, new Set(), doc, bond)) {
      if (!st.atoms.some((a) => atoms.has(a))) continue;
      for (const l of ls) {
        if (l.caption === undefined || caps.has(l.caption) || arrowText.has(l.ref)) continue;
        // An attached ID is explicit. An unattached caption has to read like an ID.
        const c = doc.captions.get(l.caption);
        if (!c || (c.attach?.role !== 'label' && !COMPOUND_NUMBER.test(plainText(c.runs).trim()))) continue;
        caps.add(l.caption);
        f.captions.push(l.caption);
      }
    }
  }
  // the reagent arrows of a cycle's steps go with them
  const mine = new Set(f.arrows);
  for (const r of doc.arrows.values()) if (r.reagentFor !== undefined && mine.has(r.reagentFor) && !mine.has(r.id)) f.arrows.push(r.id);
  const scope = scopeOf(doc, f);
  const sh = readScheme(doc, m, scope);
  if (sh.nodes.length < 2 && !sh.links.length) return null;
  const pad = Math.round(0.3 * doc.style.bondLength * 10) / 10;
  f.padX = pad; f.padY = pad;
  const smart: SmartData = { layout: sh.closed ? 'cycle' : guessLayout(sh.nodes.map((n) => n.box), sh.path), ...data };
  // (a wrapped scheme keeps its row length when it is laid out again)
  if ((smart.layout === 'rows' || smart.layout === 'snake') && smart.perRow === undefined && sh.path) {
    const per = guessPerRow(sh.nodes.map((n) => n.box), sh.path);
    if (per) smart.perRow = per;
  }
  // steps that make several loops are a cycle; ones that branch are a main route with branches,
  // laid out the way they run now; anything else keeps the layout it has
  if (!sh.path) {
    const tree = schemeNet(sh) ? null : schemeTree(sh);
    if (tree && !data?.layout) smart.layout = guessTree(sh.nodes.map((n) => n.box), tree, sh.links);
    else if (tree) { if (!TREE_LAYOUTS.has(smart.layout)) smart.layout = 'line'; }
    else if (schemeNet(sh)) smart.layout = 'cycle';
    else smart.free = true;
  }
  const b = frameBox(doc, f, m);
  if (!b) return null;
  return doc.addShape({ kind: 'geo', geo: 'rect', ...b, filled: false, lineWidth: 0, color: '#000000', frame: f, smart, name: 'Smart Scheme' }).id;
}

/** Whether a step goes on down the page: straight down, or back to the left into a row below. */
function goesDown(a: Rect, b: Rect): boolean {
  const p = mid(a), q = mid(b);
  return Math.abs(q.x - p.x) < Math.abs(q.y - p.y) || (q.x < p.x && b.y1 >= a.y2);
}

/** How a scheme read in is laid out now: in a line, down the page, or in rows. */
function guessLayout(boxes: Rect[], path: number[] | null): SmartLayout {
  if (!path || path.length < 2) return 'line';
  let across = 0, down = 0;
  for (let i = 1; i < path.length; i++) if (goesDown(boxes[path[i - 1]], boxes[path[i]])) down++; else across++;
  if (!across) return 'down';
  return down ? 'rows' : 'line';
}

/** How many steps the first row of a wrapped scheme has now: those before the first that goes on down the page (0 when none does). */
function guessPerRow(boxes: Rect[], path: number[]): number {
  for (let i = 1; i < path.length; i++) if (goesDown(boxes[path[i - 1]], boxes[path[i]])) return Math.min(20, i - 1);
  return 0;
}

/** How a scheme that branches is laid out now: its main route across the page or down it, its branches squarely beside it or fanned out. */
function guessTree(boxes: Rect[], tree: NonNullable<ReturnType<typeof schemeTree>>, links: { from: number; to: number }[]): SmartLayout {
  const c = (i: number) => mid(boxes[i]);
  const main = tree.runs[0].nodes;
  let across = 0, down = 0;
  for (let i = 1; i < main.length; i++) { const a = c(main[i - 1]), b = c(main[i]); if (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)) across++; else down++; }
  // (a main route of one species: the way its branches lead)
  if (!across && !down) for (const r of tree.runs) if (r.via !== undefined) { const a = c(links[r.via].from), b = c(links[r.via].to); if (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)) across++; else down++; }
  if (down > across) return 'down';
  // fanned out when the steps that join the branches slant
  let square = 0, slant = 0;
  for (const r of tree.runs) {
    if (r.via === undefined) continue;
    const a = c(links[r.via].from), b = c(links[r.via].to);
    const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
    if (dx < 0.35 * dy) square++; else slant++;
  }
  return slant > square ? 'tree' : 'line';
}

/** Take a Smart Scheme apart: its frame goes, and what was in it stays as it is. Call inside an edit. */
export function ungroupSmart(doc: Doc, frameId: number): Selection | null {
  const s = doc.shapes.get(frameId);
  if (!s?.smart || !s.frame) return null;
  const members = frameMembers(doc, s.frame);
  doc.removeShape(frameId);
  return members;
}

/**
 * A step with another loop on its far side (at a species two loops share, where two loops turn
 * together, into or out of a stretch they share) has no room outside it, so what joins and
 * leaves there is written inside the loop under the step's name, marked "+" and "−". Put the
 * marks on, and take them off steps that have room outside again (where small arrows show it).
 */
function markCrowded(doc: Doc, frameId: number, read: SmartRead, meshes?: [number, number][], unmark = false): void {
  const net = read.net;
  // (one loop on its own has room everywhere: its text is left as typed, unless a loop was just taken away)
  if (!net && !unmark) return;
  // (the marks the scheme put on itself: a sign typed by hand, "− 78 °C", is never taken off)
  const frame = doc.shapes.get(frameId);
  const marked = new Set(frame?.smart?.marked ?? []);
  const was = [...marked].join(',');
  // (a mark taken off by hand is no longer the scheme's: a sign typed there later is the user's)
  for (const id of marked) {
    const c = doc.captions.get(id);
    const t = c ? plainText(c.runs) : '';
    if (!t.startsWith('+ ') && !t.startsWith('− ')) marked.delete(id);
  }
  const crowd = net ? crowdedLinks(net.loops.map((lp) => ({ nodes: lp.slots, links: lp.links })), net.joins) : new Set<number>();
  for (const pair of meshes ?? []) read.links.forEach((l, k) => { if (pair.includes(l.arrow.id)) crowd.add(k); });
  const mark = (its: Item[], sign: '+ ' | '− ', on: boolean) => {
    for (const it of its) {
      const c = it.caption !== undefined ? doc.captions.get(it.caption) : undefined;
      if (!c?.runs.length) continue;
      const has = plainText(c.runs).startsWith(sign);
      if (has === on) continue;
      if (!on && !marked.has(c.id)) continue;
      const runs = c.runs.map((r) => ({ ...r }));
      if (on) {
        const like: Partial<TextRun> = { ...runs[0] };
        delete like.sub; delete like.sup; delete like.formula;
        runs.unshift({ ...like, text: sign } as TextRun);
      } else {
        let n = sign.length;
        while (n > 0 && runs.length) {
          const t = runs[0].text;
          if (t.length <= n) { n -= t.length; runs.shift(); } else { runs[0].text = t.slice(n); n = 0; }
        }
        if (!runs.length) continue;
      }
      doc.updateCaption(c.id, { runs });
      if (on) marked.add(c.id); else marked.delete(c.id);
    }
  };
  read.links.forEach((l, k) => { mark(l.above, '+ ', crowd.has(k)); mark(l.below, '− ', crowd.has(k)); });
  // (text boxes gone since are forgotten)
  for (const id of marked) if (!doc.captions.has(id)) marked.delete(id);
  const now = [...marked].sort((a, b) => a - b);
  if (frame?.smart && now.join(',') !== was) {
    const smart: SmartData = { ...frame.smart, marked: now };
    if (!now.length) delete smart.marked;
    doc.updateShape(frameId, { smart });
  }
}

/** Lay a Smart Scheme out again as its data says (or with `patch` to its data first). Call inside an edit. */
export function arrangeSmart(doc: Doc, m: Measure, frameId: number, patch?: Partial<SmartData>, meshes?: [number, number][], unmark = false, sides?: [number, 1 | -1 | 0][]): boolean {
  const s = doc.shapes.get(frameId);
  if (!s?.smart || !s.frame) return false;
  const read = readSmart(doc, m, frameId);
  const data: SmartData = { ...s.smart, ...patch };
  // several loops can only go round a cycle (and are never left as laid out by hand)
  if (read?.net) {
    if (patch?.layout && patch.layout !== 'cycle') return false;
    data.layout = 'cycle';
    delete data.free;
  }
  // one that branches goes in a line, down the page or as a tree (and is never left as laid out by hand either)
  if (read?.tree) {
    if (patch?.layout && !TREE_LAYOUTS.has(patch.layout)) return false;
    if (!TREE_LAYOUTS.has(data.layout)) data.layout = 'line';
    delete data.free;
  }
  if (patch || data.layout !== s.smart.layout || data.free !== s.smart.free) doc.updateShape(frameId, { smart: data });
  if (!read || read.slots.length < 2 && data.layout !== 'cycle') return false;
  // a layout chosen by hand lays a free scheme out too, when its steps make one line or loop
  if (data.free && !patch?.layout) return false;
  // a cycle laid out in a line or rows loses the step from the last species back to the first
  if (data.layout !== 'cycle' && read.closed && read.links.length === read.slots.length) {
    const l = read.links[read.links.length - 1];
    dropSteps(doc, frameId, read, [l]);
  }
  // a cycle laid out again (a species added, removed or made a structure) keeps its middle where it was:
  // the middle of the circle its curved step arrows lie on
  const steps = read.links.map((l) => l.arrow.id);
  // (several loops keep their first loop where it is by themselves)
  const was = !read.net && s.smart.layout === 'cycle' && data.layout === 'cycle' ? circleMiddle(doc, steps) : null;
  if (data.layout === 'cycle') markCrowded(doc, frameId, read, meshes, unmark);
  // its own look first, so it is laid out at the sizes it will have
  const plusses = restyleLined(doc, m, frameId, read, data.fmt);
  // (flowOf: as it is laid out now, before any new layout: that says which route is its main one)
  const plan = planSmart(doc, m, frameId, read, data, meshes, sides, flowOf(s.smart), plusses);
  const added = plan ? applyArrange(doc, m, plan, 'Arrange Smart Scheme') : null;
  if (!added) return false;
  const now = doc.shapes.get(frameId)!;
  const f = now.frame!;
  const arrows = [...f.arrows.filter((id) => doc.arrows.has(id)), ...added];
  // (with the marks markCrowded keeps a record of now, not those in `data`, read before it ran)
  const marked = now.smart?.marked;
  doc.updateShape(frameId, { frame: { ...f, arrows }, ...(data.free ? { smart: { ...data, free: undefined, marked } } : {}) });
  // the frame fits round it again now (as it would at the end of the change), so it is right in a file saved straight after
  const b = frameBox(doc, doc.shapes.get(frameId)!.frame!, m);
  const mid = was && circleMiddle(doc, steps);
  if (b && was && mid && Math.hypot(was.x - mid.x, was.y - mid.y) > 1e-6) {
    const dx = was.x - mid.x, dy = was.y - mid.y;
    moveFrameBy(doc, m, doc.shapes.get(frameId)!.frame!, dx, dy, plusses);
    doc.updateShape(frameId, { x1: b.x1 + dx, y1: b.y1 + dy, x2: b.x2 + dx, y2: b.y2 + dy });
  } else if (b) doc.updateShape(frameId, b);
  return true;
}

/** The reagents of a Smart Scheme's steps written on one line with a + that no step reads as its own between them, each line from left to right. */
function plusLines(doc: Doc, m: Measure, read: SmartRead): Item[][] {
  // (a step taken out since it was read, a cycle's made a line, took its reagents with it)
  const there = (it: Item): boolean => (it.caption === undefined ? it.atoms.every((a) => doc.atoms.has(a)) : doc.captions.has(it.caption));
  const sides = read.links.flatMap((l) => [l.above, l.below]).map((side) => side.filter(there)).filter((side) => side.length > 1);
  const loose = sides.length ? loosePlusses(doc, schemeItems(doc, m), ownRefs(read)) : [];
  return loose.length ? sides.flatMap((side) => joinedByPlus(side, loose, doc.style.bondLength)).filter((g) => g.length > 1) : [];
}
const plussesOf = (lines: readonly Item[][]): number[] => lines.flat().flatMap((it) => (it.plus ? [it.caption!] : []));
/** The + signs of plusLines, by id. */
const joinedPlusses = (doc: Doc, m: Measure, read: SmartRead): number[] => plussesOf(plusLines(doc, m, read));

/** Give a Smart Scheme's text and arrows a look (restyleSmart). Reagents on one line with a + stay as far apart as they were, and the + takes their look. The + signs, by id. */
function restyleLined(doc: Doc, m: Measure, frameId: number, read: SmartRead, fmt: SmartFormat | undefined, resultsSize?: number): number[] {
  const lines = plusLines(doc, m, read), plusses = plussesOf(lines), parts = smartParts(read);
  // (each text's own box: a read one has the room for a box round it)
  const boxes = (line: readonly Item[]) => line.map((it) => (it.caption === undefined ? it.box : m.captionBox(doc.captions.get(it.caption)!))), before = lines.map(boxes);
  restyleSmart(doc, frameId, fmt, { ...parts, conditions: [...parts.conditions, ...plusses] }, resultsSize);
  lines.forEach((line, k) => {
    // (a structure on the line stays, and the text goes out from the first one; text alone, from its middle)
    const was = before[k], now = boxes(line), at: number[] = [was[0].x1];
    for (let i = 1; i < line.length; i++) at.push(at[i - 1] + now[i - 1].x2 - now[i - 1].x1 + was[i].x1 - was[i - 1].x2);
    const fixed = line.findIndex((it) => it.caption === undefined), last = line.length - 1;
    const shift = fixed >= 0 ? was[fixed].x1 - at[fixed] : (was[0].x1 + was[last].x2 - at[0] - at[last] - now[last].x2 + now[last].x1) / 2;
    line.forEach((it, i) => {
      if (it.caption === undefined) return;
      const c = doc.captions.get(it.caption)!, d = { x: at[i] + shift - now[i].x1, y: (was[i].y1 + was[i].y2 - now[i].y1 - now[i].y2) / 2 };
      if (Math.hypot(d.x, d.y) > 0.01) doc.updateCaption(c.id, { x: c.x + d.x, y: c.y + d.y });
    });
  });
  // (one that reaches past the arrow's ends until the arrow is fitted to it stays the step's: its parts are kept with the arrow)
  for (const l of read.links) {
    const r = doc.arrows.get(l.arrow.id), f = r && arrowFrame(r), a = read.slots[l.from], b = read.slots[l.to];
    if (!r || !f || r.step?.manual || !a || !b) continue;
    const out = lines.some((line) => line.some((it) => {
      if (it.plus || it.caption === undefined || !(l.above.includes(it) || l.below.includes(it))) return false;
      const q = inFrame(f, m.captionBox(doc.captions.get(it.caption)!)), mid = (q.t1 + q.t2) / 2;
      return mid < -0.1 * f.length || mid > 1.1 * f.length;
    }));
    if (out) doc.updateArrow(r.id, { step: roles(a, b, l) });
  }
  return plusses;
}

/** Where laying a Smart Scheme out as `data` says would put everything (at its own sizes and spacing). */
function planSmart(doc: Doc, m: Measure, frameId: number, read: SmartRead, data: SmartData, meshes?: [number, number][], sides?: [number, 1 | -1 | 0][], flow?: Vec, plusses: readonly number[] = joinedPlusses(doc, m, read)): ArrangePlan | null {
  const scope = scopeOf(doc, doc.shapes.get(frameId)!.frame!);
  // (a + typed between two reagents, no part of the scheme, is laid out with them)
  if (plusses.length) scope.captions = new Set([...scope.captions, ...plusses]);
  const first = read.slots[0]?.items[0]?.ref;
  // (its own format's settings over the drawing style's, else the drawing style's)
  const own = formatPrefs(doc, data.fmt);
  return planArrange(doc, m, scope, {
    kind: data.layout === 'tree' ? 'fan' : data.layout, perRow: data.perRow ?? 3, anticlockwise: data.anticlockwise, reagentArrows: data.reagentArrows,
    ...(data.layout === 'cycle' && first && !read.net ? { start: first, startAngle: -Math.PI / 2 } : {}),
    ...(meshes ? { meshes } : {}),
    ...(sides ? { sides } : {}),
    ...(flow ? { flow } : {}),
    branches: true,
  }, own ?? undefined);
}

/**
 * Whether a Smart Scheme in a line, in rows, down the page or as a tree is laid out just as its
 * layout would lay it out now (nothing in it nudged by hand): such a scheme is laid out again
 * when a species or a step is retyped, so its spacing stays even.
 */
export function smartIsTidy(doc: Doc, m: Measure, frameId: number): boolean {
  const s = doc.shapes.get(frameId);
  const read = s?.smart && s.frame ? readSmart(doc, m, frameId) : null;
  if (!s?.smart || !read || read.net || read.closed || read.slots.length < 2 || smartIsFree(s.smart, read)) return false;
  const data: SmartData = { ...s.smart, layout: smartLayoutOf(s.smart, read) };
  if (data.layout === 'cycle') return false;
  const plan = planSmart(doc, m, frameId, read, data, undefined, undefined, flowOf(s.smart));
  if (!plan || plan.added.length || plan.removed.length) return false;
  const tol = 0.03 * doc.style.bondLength;
  for (const d of plan.shifts.values()) if (Math.hypot(d.x, d.y) > tol) return false;
  const near = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;
  for (const [id, a] of plan.arrows) {
    const r = doc.arrows.get(id);
    if (!r || Math.abs((a.sweep ?? 0) - (r.sweep ?? 0)) > 1e-3) return false;
    if (!(near(a.tail, r.tail) && near(a.head, r.head)) && !(near(a.tail, r.head) && near(a.head, r.tail))) return false;
  }
  return true;
}

/** The middle of the circle a cycle's curved step arrows lie on (their arcs' centres, averaged), or null. */
function circleMiddle(doc: Doc, arrows: number[]): Vec | null {
  let x = 0, y = 0, n = 0;
  for (const id of arrows) {
    const r = doc.arrows.get(id);
    if (!r?.sweep || r.bez?.length) continue;
    const c = arcCenter(r.tail, r.head, r.sweep).center;
    x += c.x; y += c.y; n++;
  }
  return n ? { x: x / n, y: y / n } : null;
}

/** Move everything in a frame by (dx, dy), with the + signs `plusses` (by id) typed between its reagents. Call inside an edit. */
function moveFrameBy(doc: Doc, m: Measure, f: Frame, dx: number, dy: number, plusses: readonly number[]): void {
  const plusAt = plusses.flatMap((id) => { const c = doc.captions.get(id); return c ? [{ id, x: c.x, y: c.y }] : []; });
  const mem = frameMembers(doc, f), by = { x: dx, y: dy };
  // (the boxes round its steps' reagents too, which aren't in its list; those that are go with the rest)
  const items = schemeItems(doc, m), moveBoxes = stepBoxMover(doc, items, shapesRound(doc, items));
  const shifts = new Map([...items.flatMap((it) => (it.atoms.some((id) => mem.atoms.has(id)) ? [it.ref] : [])), ...[...mem.captions].map((id) => 'c' + id), ...[...mem.shapes].map((id) => 's' + id)].map((ref) => [ref, by] as const));
  // (and the boxes and brackets drawn round its structures that aren't in the frame's own list)
  moveShapesRoundAll(doc, m, mem.atoms, { x: dx, y: dy }, mem.captions, mem.shapes);
  structureMover(doc)(mem.atoms, { x: dx, y: dy }, undefined, mem.shapes);
  for (const id of mem.captions) { const c = doc.captions.get(id); if (c) doc.updateCaption(id, { x: c.x + dx, y: c.y + dy }); }
  for (const id of mem.arrows) { const a = doc.arrows.get(id); if (a) doc.updateArrow(id, { tail: { x: a.tail.x + dx, y: a.tail.y + dy }, head: { x: a.head.x + dx, y: a.head.y + dy } }); }
  for (const id of mem.shapes) moveItemShape(doc, id, { x: dx, y: dy }, mem.atoms);
  moveBoxes(shifts);
  // (and a + between two of its reagents, unless it went with their box)
  for (const was of plusAt) { const c = doc.captions.get(was.id); if (c && c.x === was.x && c.y === was.y) doc.updateCaption(c.id, { x: c.x + dx, y: c.y + dy }); }
}

/** The scheme's text: species typed as text, and the conditions on its arrows. */
function smartParts(read: SmartRead): { species: number[]; conditions: number[] } {
  const caps = (its: Item[]) => its.flatMap((it) => (it.caption !== undefined ? [it.caption] : []));
  return {
    species: read.slots.flatMap((s) => (s.caption !== undefined ? [s.caption] : [])),
    conditions: read.links.flatMap((l) => [...caps(l.above), ...caps(l.below), ...caps(l.inside)]),
  };
}

/**
 * Give the scheme its own look (the gear on its species list): undefined parts follow the
 * drawing style again. Its text and arrows change, and it is laid out again with its spacing
 * (one laid out by hand keeps its places). Call inside an edit.
 */
export function formatSmart(doc: Doc, m: Measure, frameId: number, fmt: SmartFormat | undefined): boolean {
  const s = doc.shapes.get(frameId);
  if (!s?.smart || !s.frame) return false;
  const was = s.smart.fmt;
  const data: SmartData = { ...s.smart };
  const clean = cleanFormat(fmt);
  if (clean) data.fmt = clean; else delete data.fmt;
  doc.updateShape(frameId, { smart: data });
  const read = readSmart(doc, m, frameId);
  if (!read) return false;
  // parts going back to the drawing style lose the look they were given
  const back: SmartFormat = {};
  const st = doc.style;
  if (was?.font !== undefined && clean?.font === undefined) back.font = st.captionFont;
  if (was?.speciesSize !== undefined && clean?.speciesSize === undefined) back.speciesSize = st.captionSize;
  if (was?.textSize !== undefined && clean?.textSize === undefined) back.textSize = st.arrowTextSize ?? prefsOf(doc).textSize ?? st.captionSize;
  if (was?.arrowWidth !== undefined && clean?.arrowWidth === undefined) back.arrowWidth = st.arrowWidth ?? st.lineWidth;
  if (was?.headType !== undefined && clean?.headType === undefined) back.headType = 'solid';
  if (Object.keys(back).length) {
    const resultsSize = back.textSize === undefined ? undefined : st.resultsTextSize ?? back.textSize;
    restyleLined(doc, m, frameId, read, back, resultsSize);
  }
  // (an arrow with no width of its own is drawn at the style's line width, whatever its arrow width: its head goes by that)
  const styleHead = (r: Arrow) => newArrowSizes(r.lineWidth === undefined ? { ...st, arrowWidth: undefined } : st);
  if (was?.headLength !== undefined && clean?.headLength === undefined) {
    for (const id of s.frame.arrows) {
      const r = doc.arrows.get(id);
      if (!r) continue;
      // (by the width it is drawn at, its own where it has one; the style's head where that width is the scheme's, which sets no head: formatDefaults)
      const { headLength, headWidth } = clean?.arrowWidth !== undefined ? styleHead(r) : newArrowSizes({ ...st, arrowWidth: r.lineWidth });
      if (r.headLength !== headLength) doc.updateArrow(id, { headLength, headWidth: r.headLength > 0 ? r.headWidth * (headLength / r.headLength) : headWidth });
    }
  }
  // Older files can keep a zero-sized head on an arrow after their zero head length is dropped
  // from the format (alone or beside other settings): it gets the drawing style's head again.
  if (clean?.headLength === undefined) {
    for (const id of s.frame.arrows) {
      const arrow = doc.arrows.get(id);
      if (arrow?.headLength !== 0 || (arrow.headStyle === 'none' && arrow.tailStyle === 'none')) continue;
      const { headLength, headWidth } = styleHead(arrow);
      doc.updateArrow(id, { headLength, headWidth });
    }
  }
  if (smartIsFree(data, read)) { restyleLined(doc, m, frameId, read, data.fmt); return true; }
  return arrangeSmart(doc, m, frameId) || true;
}

/** A step's roles, joining slot `a` to slot `b`, with its conditions. */
function roles(a: Slot, b: Slot, l: (Pick<SmartLink, 'above' | 'below' | 'inside' | 'plusses'> & { arrow?: Arrow }) | null, was?: StepParts): StepRoles {
  const refs = (its: Item[]) => its.map((it) => it.ref);
  // (a step that still joins the same species keeps its own part of each: a species list's slot can hold
  // more than one step's species, B from A → B and B + C from B + C → D, and A → B must not become A → B + C;
  // a step that takes over another step's end, as when a species is put in or taken out before that slot,
  // takes that step's part of it, given as `was`)
  const names = (ref: string, it: Item) => it.ref === ref || (ref[0] === 'a' && it.atoms.includes(Number(ref.slice(1))));
  const own = (slot: Slot, ...tries: (string[] | undefined)[]) => {
    const fits = tries.find((t) => t?.length && t.every((ref) => slot.items.some((it) => names(ref, it))));
    return fits ? refs(slot.items.filter((it) => fits.some((ref) => names(ref, it)))) : refs(slot.items);
  };
  const st = l?.arrow?.step;
  return {
    reactants: own(a, was?.reactants, st?.reactants), products: own(b, was?.products, st?.products), above: refs(l?.above ?? []), below: refs(l?.below ?? []),
    ...(l?.plusses.length ? { plusses: refs(l.plusses) } : {}), ...(l?.inside.length ? { inside: refs(l.inside) } : {}),
    ...(l?.arrow?.step?.reagentArrows !== undefined ? { reagentArrows: l.arrow.step.reagentArrows } : {}),
    manual: true,
  };
}

/** The starting materials and products a step had (to hand on to the step that takes over its end). */
interface StepParts { reactants?: string[]; products?: string[] }

/** Each slot's part in the steps it had, where it had one step in and one step out: what the step into it made and what the step out of it took. */
function slotParts(read: SmartRead): Map<Slot, { made?: string[]; taken?: string[] }> {
  const out = new Map<Slot, { made?: string[]; taken?: string[] }>();
  read.slots.forEach((sl, k) => {
    const ins = read.links.filter((l) => l.to === k), outs = read.links.filter((l) => l.from === k);
    out.set(sl, { made: ins.length === 1 ? ins[0].arrow.step?.products : undefined, taken: outs.length === 1 ? outs[0].arrow.step?.reactants : undefined });
  });
  return out;
}

/** Join the slots up in this order with these arrows (arrow k from slot k to slot k + 1, round to the first for a cycle). */
function relink(doc: Doc, slots: Slot[], links: (SmartLink | { arrow: Arrow; above: Item[]; below: Item[]; inside: Item[]; plusses: Item[] })[], closed: boolean, before: SmartRead): void {
  const n = slots.length;
  // (a step that now leads into a slot takes the part of it the step that led there made, and one
  // that leads out of it the part the step out of it took)
  const parts = slotParts(before);
  links.forEach((l, k) => {
    if (k + 1 >= n && !closed) return;
    const a = slots[k], b = slots[(k + 1) % n];
    doc.updateArrow(l.arrow.id, { step: roles(a, b, l, { reactants: parts.get(a)?.taken, products: parts.get(b)?.made }) });
  });
}

const DEFAULT_LOOK: Omit<Arrow, 'id' | 'tail' | 'head'> = {
  headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5,
};

/**
 * Add a slot after slot `after` (−1: before the first): a new species to type over, and a new
 * arrow joining it in. The scheme is laid out again. Returns the new species' text box. Call inside an edit.
 */
export function insertSlot(doc: Doc, m: Measure, frameId: number, after: number, text = 'new species', link?: number): number | null {
  const read = readSmart(doc, m, frameId);
  const s = doc.shapes.get(frameId);
  if ((read?.net || read?.tree) && s?.frame) {
    // in a scheme that branches: on the step that was named, or after the last species of a route
    const on = link ?? read.links.findIndex((l) => l.from === after);
    return on >= 0 ? insertOnStep(doc, m, frameId, read, on, text) : read.tree ? addBranch(doc, m, frameId, after, 'out', text) : null;
  }
  if (!read || !read.chain || !s?.frame) return null;
  const { slots, links, closed } = read;
  const k = Math.max(-1, Math.min(slots.length - 1, after));
  const near = slots[Math.max(0, k)]?.box ?? frameBox(doc, s.frame, m)!;
  const L = doc.style.bondLength;
  const cap = doc.addCaption({ x: near.x2 + 2 * L, y: (near.y1 + near.y2) / 2, runs: chemRuns(text), justify: 'center' });
  const look = arrowLike(doc, links[0]?.arrow);
  const arrow = doc.addArrow({ ...DEFAULT_LOOK, ...look, sweep: 0, equilibrium: false, tail: { x: near.x2 + 0.5 * L, y: near.y2 }, head: { x: near.x2 + 1.5 * L, y: near.y2 } });
  const newSlot: Slot = { items: [{ ref: 'c' + cap.id, box: m.captionBox(cap), plus: false, atoms: [], caption: cap.id }], labels: [], box: m.captionBox(cap), caption: cap.id };
  const blank = { arrow, above: [], below: [], inside: [], plusses: [] };
  const nextSlots = [...slots.slice(0, k + 1), newSlot, ...slots.slice(k + 1)];
  // before the first species, the new one comes first (a cycle's last step then leads to it)
  const nextLinks = k < 0 ? [blank, ...links] : links[k] ? [...links.slice(0, k + 1), blank, ...links.slice(k + 1)] : [...links, blank];
  relink(doc, nextSlots, nextLinks, closed, read);
  const f = doc.shapes.get(frameId)!.frame!;
  doc.updateShape(frameId, { frame: { ...f, captions: [...f.captions, cap.id], arrows: [...f.arrows, arrow.id] } });
  arrangeSmart(doc, m, frameId);
  return cap.id;
}

/** An equilibrium arrow, as the arrow tool draws one (and as it is kept in files). */
const EQUILIBRIUM: Partial<Arrow> = { headStyle: 'halfLeft', tailStyle: 'halfLeft', equilibrium: true };

/** The look of a scheme's new arrows: its first arrow's (an equilibrium arrow's half heads aside), pointing forward even when it was drawn backwards. */
function arrowLike(doc: Doc, like: Arrow | undefined): Partial<Arrow> {
  return like
    ? { ...(like.equilibrium ? { headStyle: 'full' as const, tailStyle: 'none' as const } : forwardHeads(like)), headType: like.headType, line: like.line, headLength: like.headLength, headWidth: like.headWidth, ...(like.color ? { color: like.color } : {}), ...(like.lineWidth ? { lineWidth: like.lineWidth } : {}) }
    : newArrowSizes(doc.style);
}

/** A new species to type over, as a slot (not yet in any step). */
function newSpecies(doc: Doc, m: Measure, at: Vec, text: string): Slot {
  const cap = doc.addCaption({ x: at.x, y: at.y, runs: chemRuns(text), justify: 'center' });
  return { items: [{ ref: 'c' + cap.id, box: m.captionBox(cap), plus: false, atoms: [], caption: cap.id }], labels: [], box: m.captionBox(cap), caption: cap.id };
}

/** A new step arrow from slot a to slot b (straight for now: laying out gives it its place). */
function newStep(doc: Doc, like: Arrow | undefined, a: Slot, b: Slot, extra: Partial<Arrow> = {}, was?: StepParts): Arrow {
  const p = mid(a.box), q = mid(b.box);
  return doc.addArrow({ ...DEFAULT_LOOK, ...arrowLike(doc, like), sweep: 0, equilibrium: false, ...extra, tail: p, head: Math.hypot(q.x - p.x, q.y - p.y) > 1 ? q : { x: p.x + doc.style.bondLength, y: p.y }, step: roles(a, b, null, was) });
}

/** Add what was made to a Smart Scheme's frame. */
function intoFrame(doc: Doc, frameId: number, slots: Slot[], arrows: Arrow[], captions: number[] = []): void {
  const f = doc.shapes.get(frameId)!.frame!;
  doc.updateShape(frameId, { frame: { ...f, captions: [...f.captions, ...slots.flatMap((sl) => (sl.caption !== undefined ? [sl.caption] : [])), ...captions], arrows: [...f.arrows, ...arrows.map((r) => r.id)] } });
}

/** In a cycle of several loops: a new species on step `link`, between the two it joins. */
function insertOnStep(doc: Doc, m: Measure, frameId: number, read: SmartRead, link: number, text: string): number | null {
  const l = read.links[link];
  if (!l) return null;
  const a = read.slots[l.from], b = read.slots[l.to];
  const pa = mid(a.box), pb = mid(b.box);
  const fresh = newSpecies(doc, m, { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 }, text);
  // the step keeps its arrow and conditions as far as the new species; a new arrow goes on from there
  doc.updateArrow(l.arrow.id, { step: roles(a, fresh, l) });
  const arrow = newStep(doc, read.links[0]?.arrow, fresh, b, {}, { products: l.arrow.step?.products });
  intoFrame(doc, frameId, [fresh], [arrow]);
  arrangeSmart(doc, m, frameId, undefined, meshPairs(read));
  return fresh.caption!;
}

/** The pairs of step arrows that face each other where two loops turn together (to keep them so when laid out again after a change). */
function meshPairs(read: SmartRead, more: [number, number][] = []): [number, number][] | undefined {
  if (!read.net && !more.length) return undefined;
  const pairs = (read.net?.joins ?? []).flatMap((j): [number, number][] => (j.kind === 'mesh' ? [[read.links[j.a].arrow.id, read.links[j.b].arrow.id]] : []));
  return [...pairs, ...more];
}

/** Take steps and species away, keeping anything used by a surviving step or outside the frame. */
function dropSteps(doc: Doc, frameId: number, read: SmartRead, dropped: SmartLink[], gone: ReadonlySet<number> = new Set()): void {
  const mem = frameMembers(doc, doc.shapes.get(frameId)!.frame!);
  const dead = new Set(dropped.map((l) => l.arrow.id));
  const linkIds = new Set(read.links.map((l) => l.arrow.id));
  const kept = new Set<string>();
  const stepItems = (l: SmartLink) => [...l.above, ...l.below, ...l.inside, ...l.plusses];
  for (const l of read.links) if (!dead.has(l.arrow.id)) for (const it of stepItems(l)) kept.add(it.ref);
  read.slots.forEach((s, k) => {
    if (!gone.has(k)) for (const it of [...s.items, ...s.labels]) kept.add(it.ref);
  });
  // A step outside this scheme can also name one of its items, by any atom of a structure.
  for (const r of doc.arrows.values()) {
    const s = r.step;
    if (!s || linkIds.has(r.id)) continue;
    for (const ref of [...s.reactants, ...s.products, ...s.above, ...s.below, ...(s.inside ?? []), ...(s.plusses ?? [])]) kept.add(ref);
  }
  const removeOwn = (it: Item) => {
    if (kept.has(it.ref) || it.atoms.some((a) => !mem.atoms.has(a) || kept.has(`a${a}`))) return;
    if (it.caption !== undefined && !mem.captions.has(it.caption)) return;
    if (it.shape !== undefined && !mem.shapes.has(it.shape)) return;
    removeItem(doc, it);
  };
  for (const l of dropped) {
    for (const it of stepItems(l)) removeOwn(it);
    doc.removeArrow(l.arrow.id);
  }
  for (const r of doc.arrows.values()) if (r.reagentFor !== undefined && dead.has(r.reagentFor)) doc.removeArrow(r.id);
  for (const k of gone) for (const it of [...read.slots[k].items, ...read.slots[k].labels]) removeOwn(it);
}

/** Whether slot `k` of a cycle of several loops can be taken out by itself (a species two loops share, or one a branch hangs from, can't). */
export function canRemoveSlot(read: SmartRead, k: number): boolean {
  if (!read.net && !read.tree) return read.chain && read.slots.length > 2;
  if (read.slots.length <= 2) return false;
  const ins = read.links.filter((l) => l.to === k), outs = read.links.filter((l) => l.from === k);
  if (ins.length + outs.length === 1) return true;
  if (ins.length !== 1 || outs.length !== 1 || ins[0].from === outs[0].to) return false;
  // not when the species on either side are already joined by a step of their own
  return !read.links.some((l) => l.from === ins[0].from && l.to === outs[0].to);
}

/** Take slot `k` out, with the step leading on from it (or into it, for the last). The scheme is laid out again. Call inside an edit. */
export function removeSlot(doc: Doc, m: Measure, frameId: number, k: number): boolean {
  const read = readSmart(doc, m, frameId);
  if (!read || !read.slots[k] || !canRemoveSlot(read, k)) return false;
  if (read.net || read.tree) {
    const into = read.links.find((l) => l.to === k), out = read.links.find((l) => l.from === k);
    const drop = (out ?? into)!;
    // (the step into it takes the place of the one out of it, also where that one turns with a step of another loop,
    // unless it turns with one already: two loops at one step would lie on each other)
    const all = meshPairs(read), via = into && out && !all?.some((q) => q.includes(into.arrow.id)) ? into.arrow.id : drop.arrow.id;
    const stays = (id: number) => (id === drop.arrow.id ? via : id);
    const pairs = all?.map(([a, b]): [number, number] => [stays(a), stays(b)]).filter((q) => !q.includes(drop.arrow.id));
    // the step out of it goes, and the step into it leads on to the next species (at the end of a branch its one step goes)
    dropSteps(doc, frameId, read, [drop], new Set([k]));
    if (into && out) doc.updateArrow(into.arrow.id, { step: roles(read.slots[into.from], read.slots[out.to], into, { products: out.arrow.step?.products }) });
    arrangeSmart(doc, m, frameId, undefined, pairs);
    return true;
  }
  const { slots, links, closed } = read;
  // the step out of it goes; the last species of a line has none, so the step into it goes
  let drop = links.findIndex((l) => l.from === k);
  if (drop === -1) drop = links.findIndex((l) => l.to === k);
  const l = links[drop];
  dropSteps(doc, frameId, read, l ? [l] : [], new Set([k]));
  const nextSlots = slots.filter((_, i) => i !== k);
  const nextLinks = links.filter((_, i) => i !== drop);
  relink(doc, nextSlots, nextLinks, closed, read);
  arrangeSmart(doc, m, frameId);
  return true;
}

/** Move slot `from` to place `to`; the arrows and their conditions stay in their places between. Call inside an edit. */
export function moveSlot(doc: Doc, m: Measure, frameId: number, from: number, to: number): boolean {
  const read = readSmart(doc, m, frameId);
  if (read?.net || read?.tree) {
    // within one loop's own species, or one branch (or route): the species change places, the steps stay
    const runsNow = read.net ? [...read.net.loops.map((lp) => lp.own), ...read.net.tails.map((t) => t.slots)] : read.tree!.runs.map((r) => r.slots);
    const run = runsNow.find((r) => r.includes(from) && r.includes(to));
    if (!run || from === to) return false;
    const next = [...run];
    next.splice(next.indexOf(from), 1);
    next.splice(run.indexOf(to), 0, from);
    const now = new Map(run.map((place, i) => [place, read.slots[next[i]]]));
    const slotAt = (i: number) => now.get(i) ?? read.slots[i];
    const parts = slotParts(read);
    for (const l of read.links) if (now.has(l.from) || now.has(l.to)) doc.updateArrow(l.arrow.id, { step: roles(slotAt(l.from), slotAt(l.to), l, { reactants: parts.get(slotAt(l.from))?.taken, products: parts.get(slotAt(l.to))?.made }) });
    arrangeSmart(doc, m, frameId, undefined, meshPairs(read));
    return true;
  }
  if (!read || !read.chain || from === to || !read.slots[from] || to < 0 || to >= read.slots.length) return false;
  const slots = [...read.slots];
  const [s] = slots.splice(from, 1);
  slots.splice(to, 0, s);
  relink(doc, slots, read.links, read.closed, read);
  arrangeSmart(doc, m, frameId);
  return true;
}

function removeItem(doc: Doc, it: Item): void {
  structureRemover(doc)(it.atoms);
  if (it.caption !== undefined) doc.removeCaption(it.caption);
  if (it.shape !== undefined) doc.removeShape(it.shape);
}

/** Retype slot `k` (only a slot that is one text box). Call inside an edit. */
export function setSlotText(doc: Doc, m: Measure, frameId: number, k: number, text: string): boolean {
  return setSlotRuns(doc, m, frameId, k, chemRuns(text), false);
}

/** Retype slot `k` with formatted text, as the species list's rows give it. Call inside an edit. */
export function setSlotRuns(doc: Doc, m: Measure, frameId: number, k: number, parts: TextPart[], ownLooks = true): boolean {
  const read = readSmart(doc, m, frameId);
  const id = read?.slots[k]?.caption;
  const c = id !== undefined ? doc.captions.get(id) : undefined;
  if (!c || !partsPlain(parts).trim()) return false;
  doc.updateCaption(c.id, { runs: partsRuns(parts, c.runs[0], ownLooks) });
  return true;
}

// ---------------------------------------------------------------- species waiting for a structure

/** Point the steps at something new where they named any of `fromSet` (a species changed between text, a box and a structure). */
function swapRefs(doc: Doc, frameId: number, fromSet: ReadonlySet<string>, to: string[], outside?: ReadonlySet<string>): void {
  const f = doc.shapes.get(frameId)?.frame;
  if (!f || !fromSet.size) return;
  // (a step outside the scheme naming what was taken away, by any of its atoms, names what replaces it
  // too: left naming atoms that are gone, it would silently lose that species)
  if (outside?.size) {
    const own = new Set(f.arrows);
    for (const r of [...doc.arrows.values()]) {
      const st = r.step;
      if (!st || own.has(r.id)) continue;
      const sw = (xs: string[]) => { let put = false; return xs.flatMap((x) => (!outside.has(x) ? [x] : put ? [] : ((put = true), to))); };
      const parts = ['above', 'below', 'inside', 'plusses'] as const;
      if (![...st.reactants, ...st.products, ...parts.flatMap((p) => st[p] ?? [])].some((x) => outside.has(x))) continue;
      // (its conditions above, below or inside the arrow too, as a step in the frame has them; only a
      // plus mark that went is left out, as nothing takes its place)
      const next = { ...st, reactants: sw(st.reactants), products: sw(st.products) };
      for (const p of parts) if (st[p]) next[p] = p === 'plusses' ? st[p]!.filter((x) => !outside.has(x)) : sw(st[p]!);
      doc.updateArrow(r.id, { step: next });
    }
  }
  const sw = (xs: string[]) => {
    let put = false;
    return xs.flatMap((x) => {
      if (!fromSet.has(x)) return [x];
      if (put) return [];
      put = true;
      return to;
    });
  };
  for (const id of f.arrows) {
    const st = doc.arrows.get(id)?.step;
    if (!st) continue;
    const parts = ['above', 'below', 'inside', 'plusses'] as const;
    if (![...st.reactants, ...st.products, ...parts.flatMap((p) => st[p] ?? [])].some((x) => fromSet.has(x))) continue;
    const next = { ...st, reactants: sw(st.reactants), products: sw(st.products) };
    for (const p of parts) if (st[p]) next[p] = sw(st[p]!);
    doc.updateArrow(id, { step: next });
  }
}

/** Whether a step other than those in `except` names `ref` (as dropSteps keeps a caption another step still uses). */
function refUsedElsewhere(doc: Doc, ref: string, except: ReadonlySet<number>): boolean {
  for (const r of doc.arrows.values()) {
    const s = r.step;
    if (!s || except.has(r.id)) continue;
    if ([...s.reactants, ...s.products, ...s.above, ...s.below, ...(s.inside ?? []), ...(s.plusses ?? [])].includes(ref)) return true;
  }
  return false;
}

/** Whether a step of frame `f` other than those in `except` names any of `refs` (what such a step names is part of the scheme). */
function refsUsedInFrame(doc: Doc, f: { arrows: number[] }, refs: readonly string[], except: ReadonlySet<number>): boolean {
  for (const id of f.arrows) {
    const s = except.has(id) ? undefined : doc.arrows.get(id)?.step;
    if (s && [...s.reactants, ...s.products, ...s.above, ...s.below, ...(s.inside ?? []), ...(s.plusses ?? [])].some((r) => refs.includes(r))) return true;
  }
  return false;
}

/** The refs a step can name a structure item by: its first atom's, and each of its atoms'. */
const itemRefs = (it: { ref: string; atoms: number[] }): string[] => [it.ref, ...it.atoms.map((a) => 'a' + a)];

function swapRef(doc: Doc, frameId: number, from: string, to: string[]): void {
  swapRefs(doc, frameId, new Set([from]), to);
}

/** First atom of each distinct connected fragment among `atoms`. */
function fragmentFirsts(doc: Doc, atoms: number[]): number[] {
  const seen = new Set<number>(), firsts: number[] = [];
  for (const a of atoms) {
    if (seen.has(a) || !doc.atoms.has(a)) continue;
    const frag = [...doc.fragmentOf(a)];
    for (const x of frag) seen.add(x);
    firsts.push(minOf(frag));
  }
  return firsts;
}

/**
 * Make slot `k` (a text label) a dashed box waiting for its structure: drawn in, or pasted into
 * when the box is selected. The label is kept on the box, to go back to. Returns the box's id.
 * Call inside an edit.
 */
export function slotToHolder(doc: Doc, m: Measure, frameId: number, k: number): number | null {
  const read = readSmart(doc, m, frameId);
  const slot = read?.slots[k];
  const c = slot?.caption !== undefined ? doc.captions.get(slot.caption) : undefined;
  const f = doc.shapes.get(frameId)?.frame;
  if (!slot || !c || !f) return null;
  const L = doc.style.bondLength, b = slot.box;
  const w = Math.max(5 * L, b.x2 - b.x1 + 0.6 * L), h = 3 * L, at = mid(b);
  const sh = doc.addShape({
    kind: 'geo', geo: 'rect', x1: at.x - w / 2, y1: at.y - h / 2, x2: at.x + w / 2, y2: at.y + h / 2,
    filled: false, dashed: true, lineWidth: doc.style.lineWidth, color: '#808080', holder: { runs: structuredClone(c.runs) }, name: 'Species placeholder',
  });
  // (a step outside the scheme that names the label keeps it)
  const shared = refUsedElsewhere(doc, 'c' + c.id, new Set(f.arrows));
  if (!shared) doc.removeCaption(c.id);
  doc.updateShape(frameId, { frame: { ...f, captions: f.captions.filter((x) => x !== c.id), shapes: [...f.shapes, sh.id] } });
  // (an outside step naming the label goes on naming it, kept above, so only the scheme's steps change)
  swapRef(doc, frameId, 'c' + c.id, ['s' + sh.id]);
  arrangeSmart(doc, m, frameId);
  return sh.id;
}

/** Make slot `k`'s dashed box or 2-D structure a text label again (the label it had, or "species N"). Returns the label's id. Call inside an edit. */
export function holderToSlotText(doc: Doc, m: Measure, frameId: number, k: number): number | null {
  const read = readSmart(doc, m, frameId);
  const slot = read?.slots[k];
  const sh = slot?.holder !== undefined ? doc.shapes.get(slot.holder) : undefined;
  const f = doc.shapes.get(frameId)?.frame;
  if (!slot || !f) return null;
  if (sh?.holder) {
    const runs = sh.holder.runs?.some((r) => r.text.trim()) ? sh.holder.runs : chemRuns(`species ${k + 1}`);
    const at = mid(slot.box);
    const cap = doc.addCaption({ x: at.x, y: at.y, runs, justify: 'center' });
    doc.removeShape(sh.id);
    doc.updateShape(frameId, { frame: { ...f, shapes: f.shapes.filter((x) => x !== sh.id), captions: [...f.captions, cap.id] } });
    swapRefs(doc, frameId, new Set(['s' + sh.id]), ['c' + cap.id], new Set(['s' + sh.id]));
    arrangeSmart(doc, m, frameId);
    return cap.id;
  }
  if (slot.caption !== undefined || !slot.items.length) return null;
  const mem = frameMembers(doc, f);
  // (by any of its atoms: a step can name a structure by one that isn't its first)
  const oldRefs = new Set(slot.items.flatMap(itemRefs));
  const goneAtoms = new Set<number>(), goneCaps = new Set<number>(), goneShapes = new Set<number>();
  for (const it of [...slot.items, ...slot.labels]) {
    if (it.atoms.length && it.atoms.every((a) => mem.atoms.has(a))) for (const a of it.atoms) goneAtoms.add(a);
    if (it.caption !== undefined && mem.captions.has(it.caption)) goneCaps.add(it.caption);
    if (it.shape !== undefined && mem.shapes.has(it.shape)) goneShapes.add(it.shape);
  }
  const at = mid(slot.box);
  const cap = doc.addCaption({ x: at.x, y: at.y, runs: chemRuns(`species ${k + 1}`), justify: 'center' });
  structureRemover(doc)(goneAtoms);
  for (const c of goneCaps) doc.removeCaption(c);
  for (const s of goneShapes) doc.removeShape(s);
  doc.updateShape(frameId, {
    frame: {
      ...f,
      atoms: f.atoms.filter((a) => !goneAtoms.has(a) && doc.atoms.has(a)),
      captions: [...f.captions.filter((c) => !goneCaps.has(c)), cap.id],
      shapes: f.shapes.filter((s) => !goneShapes.has(s)),
    },
  });
  swapRefs(doc, frameId, oldRefs, ['c' + cap.id], goneRefs(goneAtoms, goneCaps, goneShapes));
  arrangeSmart(doc, m, frameId);
  return cap.id;
}

/** Replace species `k` (whether text, placeholder box, or an existing 2-D structure) with `atoms` (and optional `captions`). `take`: takes the old one out, made before the new one was put down (which can lie over it). Call inside an edit. */
export function setSlotStructure(doc: Doc, m: Measure, frameId: number, k: number, atoms: number[], captions: number[] = [], take: StructureRemover = structureRemover(doc)): boolean {
  const read = readSmart(doc, m, frameId);
  const slot = read?.slots[k];
  const f = doc.shapes.get(frameId)?.frame;
  const firsts = fragmentFirsts(doc, atoms);
  if (!slot || !f || !firsts.length) return false;
  const keepAtoms = new Set(atoms);
  const mem = frameMembers(doc, f);
  // (by any of its atoms: a step can name a structure by one that isn't its first)
  const oldRefs = new Set(slot.items.flatMap(itemRefs));
  const goneAtoms = new Set<number>(), goneCaps = new Set<number>(), goneShapes = new Set<number>();
  for (const it of [...slot.items, ...slot.labels]) {
    if (it.atoms.length && it.atoms.every((a) => mem.atoms.has(a))) for (const a of it.atoms) if (!keepAtoms.has(a)) goneAtoms.add(a);
    if (it.caption !== undefined && mem.captions.has(it.caption) && !captions.includes(it.caption)) goneCaps.add(it.caption);
    if (it.shape !== undefined && mem.shapes.has(it.shape)) goneShapes.add(it.shape);
  }
  for (const c of doc.captions.values()) if (!captions.includes(c.id) && c.attach?.atoms.some((a) => goneAtoms.has(a))) goneCaps.add(c.id);
  take(goneAtoms);
  for (const c of goneCaps) doc.removeCaption(c);
  for (const s of goneShapes) doc.removeShape(s);
  doc.updateShape(frameId, {
    frame: {
      ...f,
      atoms: [...f.atoms.filter((a) => !goneAtoms.has(a) && doc.atoms.has(a) && !firsts.includes(a)), ...firsts],
      captions: [...f.captions.filter((c) => !goneCaps.has(c) && !captions.includes(c)), ...captions],
      shapes: f.shapes.filter((s) => !goneShapes.has(s)),
    },
  });
  swapRefs(doc, frameId, oldRefs, firsts.map((a) => 'a' + a), goneRefs(goneAtoms, goneCaps, goneShapes));
  arrangeSmart(doc, m, frameId);
  return true;
}

/** The refs a step could name a species taken away by: each of its atoms, text boxes and boxes that went. */
function goneRefs(atoms: ReadonlySet<number>, captions: ReadonlySet<number>, shapes: ReadonlySet<number>): Set<string> {
  return new Set([...[...atoms].map((a) => 'a' + a), ...[...captions].map((c) => 'c' + c), ...[...shapes].map((s) => 's' + s)]);
}

/** The Smart Scheme a dashed species box is in. */
export function holderFrameOf(doc: Doc, holder: number): number | null {
  if (!doc.shapes.get(holder)?.holder) return null;
  for (const s of doc.shapes.values()) if (s.smart && s.frame?.shapes.includes(holder)) return s.id;
  return null;
}

/**
 * A structure (these atoms, and any text with it) takes the place of a dashed species box: the
 * box goes and the structure is that species. With `arrange`, the scheme is laid out again round
 * it (a paste); otherwise it stays where it was drawn. Call inside an edit.
 */
export function fillHolder(doc: Doc, m: Measure, holder: number, atoms: number[], captions: number[] = [], arrange = true): boolean {
  const frameId = holderFrameOf(doc, holder);
  const f = frameId !== null ? doc.shapes.get(frameId)?.frame : undefined;
  if (frameId === null || !f || !atoms.length) return false;
  // one atom of each structure stands for it
  const seen = new Set<number>(), firsts: number[] = [];
  for (const a of atoms) {
    if (seen.has(a) || !doc.atoms.has(a)) continue;
    const frag = [...doc.fragmentOf(a)];
    for (const x of frag) seen.add(x);
    firsts.push(minOf(frag));
  }
  if (!firsts.length) return false;
  doc.removeShape(holder);
  doc.updateShape(frameId, { frame: { ...f, shapes: f.shapes.filter((x) => x !== holder), atoms: [...f.atoms, ...firsts], captions: [...f.captions, ...captions] } });
  // (a step outside the scheme that named the box names the structure too)
  swapRefs(doc, frameId, new Set(['s' + holder]), firsts.map((a) => 'a' + a), new Set(['s' + holder]));
  if (arrange) arrangeSmart(doc, m, frameId);
  return true;
}

/** At the end of a change: atoms drawn inside a Smart Scheme's dashed species box become that species. */
export function fillHoldersDrawn(doc: Doc, before: ReadonlyMap<string, Entity | null>, m: Measure): void {
  const made = [...before].filter(([k, v]) => v === null && k[0] === 'a').map(([k]) => Number(k.slice(1))).filter((id) => doc.atoms.has(id));
  if (!made.length) return;
  for (const s of [...doc.shapes.values()]) {
    const frame = s.holder ? holderFrameOf(doc, s.id) : null;
    if (frame === null) continue;
    // (a box that is hidden or locked, or whose scheme is, stays: the structure is drawn over it)
    if ([s, doc.shapes.get(frame)].some((x) => x?.hidden || x?.locked || x?.ole?.hidden)) continue;
    // (a turned box by the corners it shows)
    const corners = shapeCorners(s);
    const inside = made.filter((id) => inPolygon(doc.atoms.get(id)!, corners));
    if (inside.length) fillHolder(doc, m, s.id, inside, [], false);
  }
}

export type StepPart = 'above' | 'below' | 'inside';

/** What a step's conditions above or below its arrow are: text, a dashed box waiting for a structure, or a drawn structure. */
export function stepPartKind(doc: Doc, l: SmartLink, part: StepPart): 'text' | 'box' | 'structure' {
  if (l[part].some((it) => it.shape !== undefined && doc.shapes.get(it.shape)?.holder)) return 'box';
  if (l[part].some((it) => it.atoms.length)) return 'structure';
  return 'text';
}

/** The dashed box in a step's conditions, if there is one. */
export function stepHolder(doc: Doc, l: SmartLink, part: StepPart): number | null {
  const it = l[part].find((x) => x.shape !== undefined && doc.shapes.get(x.shape)?.holder);
  return it?.shape ?? null;
}

/**
 * Make what joins or leaves at step `k` (its text above or below the arrow; outside a cycle's
 * loop, or on its small curved arrow) a dashed box to draw or paste a structure in, keeping the
 * text to go back to. Returns the box's id. Call inside an edit.
 */
export function stepToHolder(doc: Doc, m: Measure, frameId: number, k: number, part: Exclude<StepPart, 'inside'>): number | null {
  const read = readSmart(doc, m, frameId);
  const l = read?.links[k];
  const f = doc.shapes.get(frameId)?.frame;
  if (!read || !l || !f || stepPartKind(doc, l, part) !== 'text') return null;
  const it = l[part].find((x) => x.caption !== undefined);
  const c = it ? doc.captions.get(it.caption!) : undefined;
  const L = doc.style.bondLength;
  const am = arrowMid(l.arrow);
  const at = it ? mid(it.box) : { x: am.x, y: am.y + (part === 'above' ? -L : L) };
  const w = Math.max(3.5 * L, it ? it.box.x2 - it.box.x1 + 0.6 * L : 0), h = 2.2 * L;
  const sh = doc.addShape({
    kind: 'geo', geo: 'rect', x1: at.x - w / 2, y1: at.y - h / 2, x2: at.x + w / 2, y2: at.y + h / 2,
    filled: false, dashed: true, lineWidth: doc.style.lineWidth, color: '#808080', holder: { runs: c ? structuredClone(c.runs) : [] }, name: 'Reagent placeholder',
  });
  const step = { ...(l.arrow.step ?? roles(read.slots[l.from], read.slots[l.to], l)) };
  // (a caption another step still names stays, for that step)
  const shared = !!c && refUsedElsewhere(doc, 'c' + c.id, new Set([l.arrow.id]));
  if (c) {
    if (!shared) doc.removeCaption(c.id);
    step[part] = (step[part] ?? []).map((r) => (r === 'c' + c.id ? 's' + sh.id : r));
  } else step[part] = [...(step[part] ?? []), 's' + sh.id];
  doc.updateArrow(l.arrow.id, { step: { ...step, manual: true } });
  // (kept only for a step outside the scheme, it leaves the frame, so arranging doesn't take it as a species of the scheme)
  const inFrame = shared && refsUsedInFrame(doc, f, ['c' + c.id], new Set([l.arrow.id]));
  doc.updateShape(frameId, { frame: { ...f, captions: f.captions.filter((x) => inFrame || x !== c?.id), shapes: [...f.shapes, sh.id] } });
  arrangeSmart(doc, m, frameId);
  return sh.id;
}

/** Make a step's dashed reagent box or 2-D structure text again (the text it had, if any). Call inside an edit. */
export function stepHolderToText(doc: Doc, m: Measure, frameId: number, k: number, part: Exclude<StepPart, 'inside'>): boolean {
  const read = readSmart(doc, m, frameId);
  const l = read?.links[k];
  const f = doc.shapes.get(frameId)?.frame;
  const id = l ? stepHolder(doc, l, part) : null;
  const sh = id !== null ? doc.shapes.get(id) : undefined;
  if (!read || !l || !f) return false;
  if (sh?.holder) {
    const runs = sh.holder.runs?.some((r) => r.text.trim()) ? sh.holder.runs : null;
    const step = { ...(l.arrow.step ?? roles(read.slots[l.from], read.slots[l.to], l)) };
    let cap: number | null = null;
    if (runs) {
      const at = mid({ x1: Math.min(sh.x1, sh.x2), y1: Math.min(sh.y1, sh.y2), x2: Math.max(sh.x1, sh.x2), y2: Math.max(sh.y1, sh.y2) });
      cap = doc.addCaption({ x: at.x, y: at.y, runs, justify: 'center' }).id;
    }
    doc.removeShape(sh.id);
    step[part] = (step[part] ?? []).flatMap((r) => (r === 's' + sh.id ? (cap !== null ? ['c' + cap] : []) : [r]));
    doc.updateArrow(l.arrow.id, { step: { ...step, manual: true } });
    doc.updateShape(frameId, { frame: { ...f, shapes: f.shapes.filter((x) => x !== sh.id), captions: cap !== null ? [...f.captions, cap] : f.captions } });
    // (another step, in the frame or outside it, that named the same box names its text now, or nothing)
    swapRefs(doc, frameId, new Set(['s' + sh.id]), cap !== null ? ['c' + cap] : [], new Set(['s' + sh.id]));
    arrangeSmart(doc, m, frameId);
    return true;
  }
  if (stepPartKind(doc, l, part) !== 'structure') return false;
  const mem = frameMembers(doc, f);
  const structItems = l[part].filter((it) => it.atoms.length > 0);
  // (by any of its atoms: a step can name a structure by an atom that isn't its first)
  const oldRefs = new Set(structItems.flatMap(itemRefs));
  const goneAtoms = new Set<number>(), leaving = new Set<number>();
  // (a structure another step still names, by any of its atoms, stays for that step: only this step's
  // reference to it goes; kept only for a step outside the scheme, it leaves the frame, so arranging
  // doesn't take it as a species of the scheme and draw a step to it)
  const except = new Set([l.arrow.id]);
  const named = (it: (typeof structItems)[number]) => itemRefs(it).some((r) => refUsedElsewhere(doc, r, except));
  for (const it of structItems) {
    if (!it.atoms.every((a) => mem.atoms.has(a))) continue;
    if (!named(it)) for (const a of it.atoms) goneAtoms.add(a);
    else if (!refsUsedInFrame(doc, f, itemRefs(it), except)) for (const a of it.atoms) leaving.add(a);
  }
  structureRemover(doc)(goneAtoms);
  const step = { ...(l.arrow.step ?? roles(read.slots[l.from], read.slots[l.to], l)) };
  step[part] = (step[part] ?? []).filter((r) => !oldRefs.has(r));
  doc.updateArrow(l.arrow.id, { step: { ...step, manual: true } });
  doc.updateShape(frameId, { frame: { ...f, atoms: f.atoms.filter((a) => !goneAtoms.has(a) && !leaving.has(a) && doc.atoms.has(a)) } });
  // (another step that named the structure taken away, by any of its atoms, no longer names it)
  const gone = goneRefs(goneAtoms, new Set(), new Set());
  swapRefs(doc, frameId, gone, [], gone);
  arrangeSmart(doc, m, frameId);
  return true;
}

/** Replace what joins or leaves at step `k` (`above` or `below` its arrow) with `atoms` (and optional `captions`). `take`: takes the old one out, made before the new one was put down (which can lie over it). Call inside an edit. */
export function setStepStructure(doc: Doc, m: Measure, frameId: number, k: number, part: Exclude<StepPart, 'inside'>, atoms: number[], captions: number[] = [], take: StructureRemover = structureRemover(doc)): boolean {
  const read = readSmart(doc, m, frameId);
  const l = read?.links[k];
  const f = doc.shapes.get(frameId)?.frame;
  const firsts = fragmentFirsts(doc, atoms);
  if (!read || !l || !f || !firsts.length) return false;
  const keepAtoms = new Set(atoms);
  const mem = frameMembers(doc, f);
  // (a structure by any of its atoms: a step can name one by an atom that isn't its first)
  const oldRefs = new Set(l[part].flatMap((it) => (it.atoms.length ? itemRefs(it) : [it.ref])));
  const goneAtoms = new Set<number>(), goneCaps = new Set<number>(), goneShapes = new Set<number>(), leavingCaps = new Set<number>();
  const except = new Set([l.arrow.id]);
  for (const it of l[part]) {
    if (it.atoms.length && it.atoms.every((a) => mem.atoms.has(a))) for (const a of it.atoms) if (!keepAtoms.has(a)) goneAtoms.add(a);
    // (a text another step still names stays, for that step, as stepToHolder keeps it: only this step's
    // reference to it goes, and kept only for a step outside the scheme it leaves the frame; a box or
    // structure taken away is the new structure in every step that named it)
    if (it.caption !== undefined && mem.captions.has(it.caption) && !captions.includes(it.caption)) {
      if (!refUsedElsewhere(doc, 'c' + it.caption, except)) goneCaps.add(it.caption);
      else if (!refsUsedInFrame(doc, f, ['c' + it.caption], except)) leavingCaps.add(it.caption);
    }
    if (it.shape !== undefined && mem.shapes.has(it.shape)) goneShapes.add(it.shape);
  }
  for (const c of doc.captions.values()) if (!captions.includes(c.id) && c.attach?.atoms.some((a) => goneAtoms.has(a))) goneCaps.add(c.id);
  take(goneAtoms);
  for (const c of goneCaps) doc.removeCaption(c);
  for (const s of goneShapes) doc.removeShape(s);
  const step = { ...(l.arrow.step ?? roles(read.slots[l.from], read.slots[l.to], l)) };
  const newRefs = firsts.map((a) => 'a' + a);
  step[part] = [...(step[part] ?? []).filter((r) => !oldRefs.has(r)), ...newRefs];
  doc.updateArrow(l.arrow.id, { step: { ...step, manual: true } });
  // (another step, in the frame or outside it, that named a reagent box, text or structure taken away
  // here names the new structure instead, as a species changed in its slot is renamed everywhere)
  const gone = goneRefs(goneAtoms, goneCaps, goneShapes);
  swapRefs(doc, frameId, gone, newRefs, gone);
  doc.updateShape(frameId, {
    frame: {
      ...f,
      atoms: [...f.atoms.filter((a) => !goneAtoms.has(a) && doc.atoms.has(a) && !firsts.includes(a)), ...firsts],
      captions: [...f.captions.filter((c) => !goneCaps.has(c) && !leavingCaps.has(c) && !captions.includes(c)), ...captions],
      shapes: f.shapes.filter((s) => !goneShapes.has(s)),
    },
  });
  arrangeSmart(doc, m, frameId);
  return true;
}

/** The text of a step's conditions above or below its arrow, or its name inside a cycle (the first text box there). */
export function stepText(doc: Doc, l: SmartLink, part: StepPart): string {
  const it = l[part].find((x) => x.caption !== undefined);
  const c = it ? doc.captions.get(it.caption!) : undefined;
  return c ? runsMarkup(c.runs) : '';
}

/**
 * Retype a step's conditions (or its name inside a cycle): the first text box there changes, a
 * new one is written when there is none, and an emptied one goes. The scheme is laid out again
 * when one is added or taken away. Call inside an edit.
 */
export function setStepText(doc: Doc, m: Measure, frameId: number, k: number, part: StepPart, text: string, keepPlaces = false): boolean {
  return setStepRuns(doc, m, frameId, k, part, chemRuns(text.trim()), false, keepPlaces);
}

/**
 * Retype a step's conditions with formatted text, as the species list's rows give it. Call inside an edit.
 * `keepPlaces`: a conditions caption added or taken away does not lay the scheme out again (Lock Structures: its structures stay).
 */
export function setStepRuns(doc: Doc, m: Measure, frameId: number, k: number, part: StepPart, parts: TextPart[], ownLooks = true, keepPlaces = false): boolean {
  const read = readSmart(doc, m, frameId);
  const l = read?.links[k];
  if (!read || !l) return false;
  const it = l[part].find((x) => x.caption !== undefined);
  const c = it ? doc.captions.get(it.caption!) : undefined;
  // spaces at the ends go
  const trimmed = parts.map((p) => ({ ...p })).filter((p) => p.text);
  if (trimmed.length) { trimmed[0].text = trimmed[0].text.trimStart(); trimmed[trimmed.length - 1].text = trimmed[trimmed.length - 1].text.trimEnd(); }
  const t = partsPlain(trimmed).trim();
  if (c && t) { doc.updateCaption(c.id, { runs: partsRuns(trimmed, c.runs[0], ownLooks) }); return true; }
  if (!c && !t) return false;
  const step = { ...(l.arrow.step ?? roles(read.slots[l.from], read.slots[l.to], l)) };
  const f = doc.shapes.get(frameId)!.frame!;
  if (c) {
    // (a caption another step still names stays, for that step; kept only for a step outside the scheme, it leaves the frame)
    const except = new Set([l.arrow.id]);
    if (!refUsedElsewhere(doc, 'c' + c.id, except)) doc.removeCaption(c.id);
    else if (!refsUsedInFrame(doc, f, ['c' + c.id], except)) doc.updateShape(frameId, { frame: { ...f, captions: f.captions.filter((x) => x !== c.id) } });
    step[part] = (step[part] ?? []).filter((r) => r !== 'c' + c.id);
    doc.updateArrow(l.arrow.id, { step });
    // (with nothing left there, its small arrow round a cycle goes too, as laying out would have it)
    if (keepPlaces && part !== 'inside' && l[part].length === 1) {
      const path = pathPoints(l.arrow);
      for (const x of [...doc.arrows.values()]) if (x.reagentFor === l.arrow.id && (nearCurve(path, x.head) < nearCurve(path, x.tail)) === (part === 'above')) doc.removeArrow(x.id);
      const now = doc.shapes.get(frameId)!.frame!;
      doc.updateShape(frameId, { frame: { ...now, arrows: now.arrows.filter((a) => doc.arrows.has(a)) } });
    }
  } else {
    const mid = arrowMid(l.arrow), L = doc.style.bondLength;
    const fmt = doc.shapes.get(frameId)!.smart?.fmt;
    const n = doc.addCaption({ x: mid.x, y: mid.y + (part === 'above' ? -0.6 * L : part === 'below' ? 1.2 * L : 2 * L), runs: styledRuns(partsRuns(trimmed), fmt?.font, fmt?.textSize), justify: 'center' });
    if (keepPlaces) besideStep(doc, m, read, l, part, n);
    step[part] = [...(step[part] ?? []), 'c' + n.id];
    doc.updateArrow(l.arrow.id, { step: { ...step, manual: true } });
    doc.updateShape(frameId, { frame: { ...f, captions: [...f.captions, n.id] } });
  }
  if (!keepPlaces) arrangeSmart(doc, m, frameId);
  return true;
}

/**
 * A step's new text put beside its arrow where the arrow is, for a scheme that is not laid out again: across from the middle of the
 * arrow whichever way it points (above it on the page, or on the right of an upright one; outside a cycle), below on the other side, clear of what is on that side already.
 */
function besideStep(doc: Doc, m: Measure, read: SmartRead, l: SmartLink, part: StepPart, c: Caption): void {
  const r = l.arrow, { p, d } = alongCurve(pathPoints(r), 0.5);
  let n = { x: d.y, y: -d.x };
  if (r.sweep || r.bez?.length) {
    const loop = read.net?.loops.find((x) => x.links.includes(read.links.indexOf(l)))?.slots.map((i) => read.slots[i]) ?? read.slots;
    const at = loop.map((s) => mid(s.box)), centre = { x: at.reduce((s, q) => s + q.x, 0) / at.length, y: at.reduce((s, q) => s + q.y, 0) / at.length };
    if (dot(n, sub(p, centre)) < 0) n = { x: -n.x, y: -n.y };
  } else if (Math.abs(n.y) > 0.01 ? n.y > 0 : n.x < 0) n = { x: -n.x, y: -n.y };
  if (part !== 'above') n = { x: -n.x, y: -n.y };
  /** Half of a box as seen along the way out from the arrow. */
  const half = (b: Rect) => (Math.abs(n.x) * (b.x2 - b.x1) + Math.abs(n.y) * (b.y2 - b.y1)) / 2;
  const sp = spacing(doc.style.bondLength, prefsOf(doc));
  let out = part === 'above' ? sp.conditions : sp.conditionsBelow;
  for (const it of part === 'above' ? l.above : [...l.inside, ...l.below]) out = Math.max(out, dot(n, sub(mid(it.box), p)) + half(it.box) + sp.stack);
  const box = m.captionBox(c), now = mid(box), far = out + half(box);
  doc.updateCaption(c.id, { x: c.x + p.x + n.x * far - now.x, y: c.y + p.y + n.y * far - now.y });
}

// ---------------------------------------------------------------- loops and branches

/** How a new loop is joined to a cycle: at a species both loops share, along a stretch of species (from one to another, the way the arrows go), facing a step, or beside it. */
export type LoopJoin =
  | { kind: 'share'; slot: number }
  | { kind: 'fused'; from: number; to: number }
  | { kind: 'mesh'; link: number }
  | { kind: 'beside' };

/** The species of each loop of a cycle, in arrow order (none when it isn't one). */
function loopsOf(read: SmartRead): number[][] {
  return read.net ? read.net.loops.map((lp) => lp.slots) : read.closed && read.chain ? [read.slots.map((_, i) => i)] : [];
}

/**
 * Whether a new loop can share species `k`: it is on exactly one loop. One off the loops (a
 * precatalyst) or already shared by two can't take a third, which readNet can't lay out.
 */
export function canShareSpecies(loops: readonly (readonly number[])[], k: number): boolean {
  return loops.filter((lp) => lp.includes(k)).length === 1;
}

/** The species from slot `from` on to slot `to` along the steps of one loop (both included), or null when no loop runs that way. */
export function stretch(read: SmartRead, from: number, to: number): number[] | null {
  const loops = loopsOf(read);
  for (const lp of loops) {
    const a = lp.indexOf(from), b = lp.indexOf(to);
    if (a < 0 || b < 0 || a === b) continue;
    const n = lp.length, len = ((b - a + n) % n) + 1;
    // some of the loop has to be left over for the loop that is there already: not every species
    // of it (but a loop of two has only the one step to share, with the other step left over)
    if (len < 2 || (len >= n && n > 2)) continue;
    return Array.from({ length: len }, (_, k) => lp[(a + k) % n]);
  }
  return null;
}

/**
 * Add a loop of `count` new species to a cycle, joined as `join` says. The scheme is laid out
 * again. Returns the new species' text boxes (null when it can't be joined that way). Call inside an edit.
 */
export function addLoop(doc: Doc, m: Measure, frameId: number, join: LoopJoin, count = 3): number[] | null {
  const read = readSmart(doc, m, frameId);
  const s = doc.shapes.get(frameId);
  if (!read || !s?.frame || !s.smart) return null;
  if (!read.net && !(read.closed && read.chain)) return null;
  const box = frameBox(doc, s.frame, m);
  if (!box) return null;
  const L = doc.style.bondLength;
  const least = join.kind === 'share' || join.kind === 'fused' ? 1 : 2;
  const n = Math.max(least, Math.min(12, Math.round(count)));
  let first: Slot, last: Slot;
  if (join.kind === 'share') {
    if (!read.slots[join.slot] || !canShareSpecies(loopsOf(read), join.slot)) return null;
    first = last = read.slots[join.slot];
  } else if (join.kind === 'fused') {
    const path = stretch(read, join.from, join.to);
    // (each species of the stretch is on the new loop too: none may be on two loops already, or it
    // would be on three, which readNet can't lay out)
    const loops = loopsOf(read);
    if (!path || !path.every((k) => canShareSpecies(loops, k))) return null;
    // the new loop runs on from the end of the stretch and comes back to its start
    first = read.slots[join.to]; last = read.slots[join.from];
  } else if (join.kind === 'mesh' && !read.links[join.link]) return null;
  // well clear of the rest until it is laid out, so nothing of it is taken for part of another loop
  const fresh = Array.from({ length: n }, (_, k) => newSpecies(doc, m, { x: box.x2 + (8 + 6 * k) * L, y: box.y1 - 12 * L }, `Species ${read.slots.length + k + 1}`));
  const like = read.links[0]?.arrow;
  const arrows: Arrow[] = [];
  for (let k = 0; k + 1 < n; k++) arrows.push(newStep(doc, like, fresh[k], fresh[k + 1]));
  if (join.kind === 'share' || join.kind === 'fused') {
    arrows.unshift(newStep(doc, like, first!, fresh[0]));
    arrows.push(newStep(doc, like, fresh[n - 1], last!));
  } else arrows.push(newStep(doc, like, fresh[n - 1], fresh[0]));
  intoFrame(doc, frameId, fresh, arrows);
  const pairs = meshPairs(read, join.kind === 'mesh' ? [[read.links[join.link].arrow.id, arrows[arrows.length - 1].id]] : []) ?? [];
  arrangeSmart(doc, m, frameId, undefined, pairs);
  return fresh.map((sl) => sl.caption!);
}

/** Text in a Smart Scheme that is no species, label or condition: for each loop, the one nearest its middle (the catalyst's name). */
export function loopMiddles(doc: Doc, m: Measure, frameId: number, read: SmartRead): (number | undefined)[] {
  const f = doc.shapes.get(frameId)?.frame;
  const loops = read.net ? read.net.loops.map((lp) => lp.slots) : read.closed ? [read.slots.map((_, i) => i)] : [];
  if (!f || !loops.length) return [];
  const used = new Set<number>();
  for (const sl of read.slots) for (const it of [...sl.items, ...sl.labels]) if (it.caption !== undefined) used.add(it.caption);
  for (const l of read.links) for (const it of [...l.above, ...l.below, ...l.inside, ...l.plusses]) if (it.caption !== undefined) used.add(it.caption);
  const centres = loops.map((lp) => loopCentre(read, lp));
  const out: (number | undefined)[] = loops.map(() => undefined);
  for (const id of frameMembers(doc, f).captions) {
    const c = doc.captions.get(id);
    if (!c || used.has(id)) continue;
    const p = mid(m.captionBox(c));
    let best = 0;
    centres.forEach((q, i) => { if (Math.hypot(q.x - p.x, q.y - p.y) < Math.hypot(centres[best].x - p.x, centres[best].y - p.y)) best = i; });
    if (out[best] === undefined) out[best] = id;
  }
  return out;
}

const loopCentre = (read: SmartRead, slots: number[]): Vec => {
  const ps = slots.map((i) => mid(read.slots[i].box));
  return { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: ps.reduce((a, p) => a + p.y, 0) / ps.length };
};

/** Write `parts` in the middle of loop `loop` (the catalyst's name); nothing typed takes it away. Call inside an edit. `keepPlaces`: the scheme is not laid out again (Lock Structures). */
export function setLoopMiddle(doc: Doc, m: Measure, frameId: number, loop: number, parts: TextPart[], keepPlaces = false): boolean {
  const read = readSmart(doc, m, frameId);
  if (!read) return false;
  const now = loopMiddles(doc, m, frameId, read);
  if (loop < 0 || loop >= now.length) return false;
  const id = now[loop], text = partsPlain(parts).trim();
  if (id !== undefined) {
    const c = doc.captions.get(id)!;
    if (text) doc.updateCaption(id, { runs: partsRuns(parts, c.runs[0]) });
    else doc.removeCaption(id);
  } else {
    if (!text) return false;
    const slots = read.net ? read.net.loops[loop].slots : read.slots.map((_, i) => i);
    const at = loopCentre(read, slots);
    const cap = doc.addCaption({ x: at.x, y: at.y, runs: partsRuns(parts), justify: 'center' });
    intoFrame(doc, frameId, [], [], [cap.id]);
  }
  if (!keepPlaces) arrangeSmart(doc, m, frameId, undefined, meshPairs(read));
  return true;
}

/**
 * Take loop `loop` out of a cycle of several loops (not the first): its own species and steps,
 * what is written in its middle, the branches off it, and the loops joined to it by something
 * they share. Loops that only turned with it stay. Call inside an edit.
 */
export function removeLoop(doc: Doc, m: Measure, frameId: number, loop: number): boolean {
  const read = readSmart(doc, m, frameId);
  const net = read?.net;
  if (!read || !net || loop < 1 || loop >= net.loops.length) return false;
  const middles = loopMiddles(doc, m, frameId, read);
  const loopsGone = new Set([loop]);
  const gone = new Set(net.loops[loop].own);
  for (let grew = true; grew;) {
    grew = false;
    for (const j of net.joins) {
      if (loopsGone.has(j.child)) continue;
      const lost = j.kind === 'share' ? gone.has(j.node) : j.kind === 'fused' ? j.path.some((x) => gone.has(x)) : false;
      if (!lost) continue;
      loopsGone.add(j.child);
      for (const x of net.loops[j.child].own) gone.add(x);
      grew = true;
    }
  }
  for (const t of net.tails) if (gone.has(t.at)) for (const x of t.slots) gone.add(x);
  const pairs = meshPairs(read)!;
  // its steps go too, with the species they join: and a step of its own between two species it
  // shares (a loop fused to another with no species of its own is only that step)
  const kept = new Set(net.loops.flatMap((lp, i) => (loopsGone.has(i) ? [] : lp.links)));
  const ownLinks = new Set([...loopsGone].flatMap((i) => net.loops[i].links).filter((li) => !kept.has(li)));
  const dropped = read.links.filter((l, li) => gone.has(l.from) || gone.has(l.to) || ownLinks.has(li));
  const dead = new Set(dropped.map((l) => l.arrow.id));
  dropSteps(doc, frameId, read, dropped, gone);
  for (const li of loopsGone) { const id = middles[li]; if (id !== undefined && doc.captions.has(id)) doc.removeCaption(id); }
  arrangeSmart(doc, m, frameId, undefined, pairs.filter(([a, b]) => !dead.has(a) && !dead.has(b)), true);
  return true;
}

/**
 * Add a species off the cycle at slot `k`: one that comes in (a precatalyst), goes out (a
 * deactivated species), or is in equilibrium with it (a resting state). Returns its text box.
 * Call inside an edit.
 */
export function addBranch(doc: Doc, m: Measure, frameId: number, k: number, dir: 'in' | 'out' | 'both', text?: string, side: 1 | -1 | 0 = 0): number | null {
  const read = readSmart(doc, m, frameId);
  const s = doc.shapes.get(frameId);
  const on = read?.slots[k];
  if (!read || !on || !s?.frame || !(read.net || read.tree || read.chain)) return null;
  const box = frameBox(doc, s.frame, m);
  if (!box) return null;
  const L = doc.style.bondLength;
  const round = !!read.net || read.closed;
  // a scheme in rows goes into a line first (a scheme that branches has no rows), so its main route is plain to read
  if (!round && read.chain && !smartIsFree(s.smart!, read) && (s.smart!.layout === 'rows' || s.smart!.layout === 'snake')) {
    arrangeSmart(doc, m, frameId, { layout: 'line' });
    return addBranch(doc, m, frameId, k, dir, text, side);
  }
  // (off a cycle: well away, to be placed; off a line: just beside the species it joins, square to the way the scheme runs, so the main route still reads as the main route)
  const c = mid(on.box), down = s.smart!.layout === 'down';
  const fresh = newSpecies(doc, m, round ? { x: box.x2 + 8 * L, y: box.y1 - 12 * L } : down ? { x: on.box.x2 + 4 * L, y: c.y } : { x: c.x, y: on.box.y2 + 4 * L }, text ?? (round ? 'off-cycle species' : 'new species'));
  const like = read.links[0]?.arrow;
  const arrow = dir === 'in' ? newStep(doc, like, fresh, on) : newStep(doc, like, on, fresh, dir === 'both' ? EQUILIBRIUM : {});
  intoFrame(doc, frameId, [fresh], [arrow]);
  // (off a line or a branch: on the side that was asked for; a scheme in rows becomes a line with a branch)
  arrangeSmart(doc, m, frameId, undefined, round ? meshPairs(read) ?? [] : undefined, false, round ? undefined : [[arrow.id, side]]);
  return fresh.caption!;
}

/**
 * A new Smart Scheme of species with no steps yet, made a tree: the first species (furthest left,
 * then highest) leads to each of the others. Call inside an edit, before it is arranged.
 */
export function fanSteps(doc: Doc, m: Measure, frameId: number): boolean {
  const read = readSmart(doc, m, frameId);
  if (!read || read.links.length || read.slots.length < 2) return false;
  const at = (sl: Slot) => mid(sl.box);
  const order = [...read.slots].sort((a, b) => at(a).x - at(b).x || at(a).y - at(b).y);
  const arrows = order.slice(1).map((sl) => newStep(doc, undefined, order[0], sl));
  intoFrame(doc, frameId, [], arrows);
  return true;
}

/** The runs that go when run `run` of a scheme that branches is taken out: itself and the branches off it. */
function runsUnder(tree: SmartTree, run: number): Set<number> {
  const gone = new Set([run]);
  for (let grew = true; grew;) {
    grew = false;
    tree.runs.forEach((r, i) => { if (r.parent !== undefined && gone.has(r.parent) && !gone.has(i)) { gone.add(i); grew = true; } });
  }
  return gone;
}

/**
 * Take branch `run` out of a scheme that branches (not its main route): its species and steps,
 * the step that joins it, and the branches off it. Call inside an edit.
 */
export function removeBranch(doc: Doc, m: Measure, frameId: number, run: number): boolean {
  const read = readSmart(doc, m, frameId);
  const tree = read?.tree;
  if (!read || !tree || !tree.runs[run] || tree.runs[run].parent === undefined) return false;
  const gone = new Set<number>();
  for (const i of runsUnder(tree, run)) for (const k of tree.runs[i].slots) gone.add(k);
  const dropped = read.links.filter((l) => gone.has(l.from) || gone.has(l.to));
  dropSteps(doc, frameId, read, dropped, gone);
  arrangeSmart(doc, m, frameId);
  return true;
}

/** Turn a branch's joining step round: one that led away from the main route leads into it, and back. Call inside an edit. */
export function reverseStep(doc: Doc, m: Measure, frameId: number, k: number): boolean {
  const read = readSmart(doc, m, frameId);
  const l = read?.links[k];
  if (!read || !l || read.net || read.closed) return false;
  // not when it would make the steps lead round in a loop
  const next = read.links.map((x, i) => (i === k ? { from: x.to, to: x.from } : { from: x.from, to: x.to }));
  const seen = new Set<number>();
  const reach = (i: number): boolean => { if (i === l.to) return true; if (seen.has(i)) return false; seen.add(i); return next.some((x, xi) => xi !== k && x.from === i && reach(x.to)); };
  if (reach(l.from)) return false;
  // (it now takes what it made and makes what it took)
  doc.updateArrow(l.arrow.id, { step: roles(read.slots[l.to], read.slots[l.from], l, { reactants: l.arrow.step?.products, products: l.arrow.step?.reactants }) });
  arrangeSmart(doc, m, frameId);
  return true;
}

/** The names of a cycle's steps, all short (OA) or all in full (oxidative addition), where they are ones it knows; null when none is. */
export function stepNamesNow(doc: Doc, read: SmartRead): 'short' | 'full' | null {
  let short = 0, full = 0;
  for (const l of read.links) for (const it of l.inside) {
    const c = it.caption !== undefined ? doc.captions.get(it.caption) : undefined;
    if (!c) continue;
    const t = plainText(c.runs).trim();
    if (fullName(t) !== t) short++; else if (shortName(t) !== t) full++;
  }
  return short + full === 0 ? null : full > short ? 'full' : 'short';
}

/** Write every step name the cycle knows short or in full. Call inside an edit. */
export function setStepNames(doc: Doc, m: Measure, frameId: number, how: 'short' | 'full'): boolean {
  const read = readSmart(doc, m, frameId);
  if (!read) return false;
  let any = false;
  for (const l of read.links) for (const it of l.inside) {
    const c = it.caption !== undefined ? doc.captions.get(it.caption) : undefined;
    if (!c) continue;
    const t = plainText(c.runs).trim();
    const next = how === 'short' ? shortName(t) : fullName(t);
    if (next === t) continue;
    doc.updateCaption(c.id, { runs: markupRuns(next, c.runs[0]) });
    any = true;
  }
  if (any) arrangeSmart(doc, m, frameId, undefined, meshPairs(read));
  return any;
}

/**
 * Set the per-step incoming/outgoing reagent-arrow override on step `stepIdx` of Smart Scheme `id`.
 * When `on` is false, removes any small reagent arrows for that step; re-arranges so arrows and
 * captions stay cleanly placed. Call inside an edit.
 */
export function setStepReagentArrows(doc: Doc, m: Measure, id: number, stepIdx: number, on: boolean): boolean {
  const s = doc.shapes.get(id);
  const read = s?.smart && s.frame ? readSmart(doc, m, id) : null;
  const l = read?.links[stepIdx];
  if (!s?.smart || !s.frame || !read || !l) return false;
  if (l.arrow.step?.reagentArrows === on) return false;
  const step: StepRoles = { ...(l.arrow.step ?? roles(read.slots[l.from], read.slots[l.to], l)), reagentArrows: on, manual: true };
  doc.updateArrow(l.arrow.id, { step });
  if (!on) {
    const removed: number[] = [];
    for (const r of [...doc.arrows.values()]) {
      if (r.reagentFor === l.arrow.id) { doc.removeArrow(r.id); removed.push(r.id); }
    }
    if (removed.length) {
      const f = doc.shapes.get(id)!.frame!;
      const gone = new Set(removed);
      doc.updateShape(id, { frame: { ...f, arrows: f.arrows.filter((aid) => !gone.has(aid)) } });
    }
  }
  if (!smartIsFree(s.smart, read)) arrangeSmart(doc, m, id, undefined, meshPairs(read));
  return true;
}

/**
 * The size a scheme's species text, conditions, Results text and arrows have now: the one they all
 * share, or the drawing's own when it has none of them. Undefined where they differ (given sizes of
 * their own by hand): one size for the scheme would be given to them all at its next layout.
 */
function looksNow(doc: Doc, m: Measure, id: number): Pick<SmartFormat, (typeof SIZE_FORMAT)[number]> {
  const read = readSmart(doc, m, id);
  if (!read) return {};
  const d = formatDefaults(doc);
  const parts = smartParts(read);
  const only = (sizes: number[], none: number): number | undefined =>
    (!sizes.length ? none : sizes.every((v) => Math.abs(v - sizes[0]) < 1e-3) ? sizes[0] : undefined);
  const text = (ids: number[], results: boolean | null) => ids.flatMap((c) => {
    const cap = doc.captions.get(c);
    return cap && (results === null || !!cap.results === results) ? cap.runs.map((r) => r.size ?? doc.style.captionSize) : [];
  });
  const textSize = only(text(parts.conditions, false), d.textSize), resultsSize = only(text(parts.conditions, true), d.resultsSize);
  const arrows = (doc.shapes.get(id)?.frame?.arrows ?? []).flatMap((r) => doc.arrows.get(r) ?? []);
  return {
    speciesSize: only(text(parts.species, null), d.speciesSize),
    ...(textSize !== undefined && resultsSize !== undefined ? { textSize, resultsSize } : {}),
    arrowWidth: only(arrows.map((r) => r.lineWidth ?? doc.style.lineWidth), d.arrowWidth),
    headLength: only(arrows.map((r) => r.headLength), d.headLength),
  };
}

/** The smallest text a scheme made smaller gets, in points. */
const LEAST_TEXT = 2;

/**
 * Uniformly scale Smart Scheme `id` about its center to fit `targetW` × `targetH` points
 * (clamped to >= 40 pt), scaling atoms, bonds, captions (including font sizes), arrows, shapes,
 * frame padding, and format sizes together, then refitting the scheme frame. Call inside an edit.
 */
export function resizeSmart(doc: Doc, m: Measure, id: number, targetW: number, targetH: number): boolean {
  const s = doc.shapes.get(id);
  if (!s?.smart || !s.frame || !Number.isFinite(targetW) || !Number.isFinite(targetH)) return false;
  const cur = frameBox(doc, s.frame, m);
  if (!cur) return false;
  const w0 = cur.x2 - cur.x1, h0 = cur.y2 - cur.y1;
  if (!(w0 > 1e-3 && h0 > 1e-3)) return false;
  const MIN_PT = 40;
  const wantW = Math.max(MIN_PT, targetW), wantH = Math.max(MIN_PT, targetH);
  const kw = wantW / w0, kh = wantH / h0;
  const wChanged = Math.abs(kw - 1) >= 1e-3, hChanged = Math.abs(kh - 1) >= 1e-3;
  // (no side past 200 inches, the largest page a PDF can have: a size typed in the wrong unit would be lost from view)
  const most = Math.max(1, 14400 / Math.max(w0, h0));
  const k = Math.min(most, wChanged && !hChanged ? kw : hChanged && !wChanged ? kh : Math.min(kw, kh));
  if (!(k > 0) || Math.abs(k - 1) < 1e-4) return false;

  const c0: Vec = { x: (cur.x1 + cur.x2) / 2, y: (cur.y1 + cur.y2) / 2 };
  const at = (p: Vec): Vec => ({ x: c0.x + (p.x - c0.x) * k, y: c0.y + (p.y - c0.y) * k });
  const len = (v: number | undefined) => (v === undefined ? undefined : v * k);
  const baseSize = doc.style.captionSize;
  const lw0 = doc.style.lineWidth;
  const scaleRun = (r: TextRun): TextRun => ({ ...r, size: Math.max(LEAST_TEXT, Math.round((r.size ?? baseSize) * k * 100) / 100) });

  const mem = frameMembers(doc, s.frame);
  // (the structures' repeat brackets too, which the scheme doesn't list)
  for (const id of repeatBracketsOf(doc)(mem.atoms)) mem.shapes.add(id);
  const looks = looksNow(doc, m, id);
  for (const aid of mem.atoms) {
    const a = doc.atoms.get(aid);
    if (a) doc.updateAtom(aid, { ...at(a), s: (a.s ?? 1) * k, ...nudgeOver(a, at), ...(a.marginWidth !== undefined ? { marginWidth: a.marginWidth * k } : {}), ...scaleOwnLabels(a, k) });
  }
  for (const bid of mem.bonds) {
    const bd = doc.bonds.get(bid);
    if (bd) doc.updateBond(bid, { s: (bd.s ?? 1) * k, ...scaleOwnWidths(bd, k), ...scaleOwnLabels(bd, k) });
  }
  for (const cid of mem.captions) {
    const c = doc.captions.get(cid);
    if (!c) continue;
    doc.updateCaption(cid, {
      ...at(c),
      runs: c.runs.map(scaleRun),
      ...(c.width !== undefined ? { width: c.width * k } : {}),
      ...(c.wrap !== undefined ? { wrap: c.wrap * k } : {}),
      ...(c.lineHeight !== undefined ? { lineHeight: c.lineHeight * k } : {}),
      ...(c.boxH !== undefined ? { boxH: c.boxH * k } : {}),
      ...(c.inBox ? { inBox: scaleInBox(c.inBox, k) } : {}),
      ...(c.paras ? { paras: c.paras.map((p) => ({ ...p, spaceBefore: len(p.spaceBefore), spaceAfter: len(p.spaceAfter), indent: len(p.indent) })) } : {}),
    });
  }
  for (const rid of mem.arrows) {
    const r = doc.arrows.get(rid);
    if (!r) continue;
    const lw = (r.lineWidth ?? lw0) * k;
    doc.updateArrow(rid, {
      tail: at(r.tail),
      head: at(r.head),
      headLength: r.headLength * k,
      headWidth: r.headWidth * k,
      lineWidth: Math.abs(lw - lw0) < 1e-4 ? undefined : lw,
      ...(r.boldWidth !== undefined ? { boldWidth: r.boldWidth * k } : {}),
      ...(r.hashSpacing !== undefined ? { hashSpacing: r.hashSpacing * k } : {}),
      ...(r.shaftSpacing !== undefined ? { shaftSpacing: r.shaftSpacing * k } : {}),
    });
  }
  for (const sid of mem.shapes) {
    const sh = doc.shapes.get(sid);
    if (!sh) continue;
    const p1 = at({ x: sh.x1, y: sh.y1 }), p2 = at({ x: sh.x2, y: sh.y2 });
    doc.updateShape(sid, {
      x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y,
      ...(sh.lineWidth !== undefined ? { lineWidth: sh.lineWidth * k } : {}),
      ...(sh.radius !== undefined ? { radius: sh.radius * k } : {}),
      ...(sh.poly ? { poly: sh.poly.map(at) } : {}),
      ...(sh.holder?.runs ? { holder: { ...sh.holder, runs: sh.holder.runs.map(scaleRun) } } : {}),
    });
  }

  const nextFrame: Frame = {
    ...s.frame,
    padX: Math.round(s.frame.padX * k * 100) / 100,
    padY: Math.round(s.frame.padY * k * 100) / 100,
  };
  let nextSmart: SmartData | undefined;
  {
    // Spacing the scheme doesn't set itself follows the drawing's style and settings, which the
    // next layout would read at their old size, so it is written out, scaled (with or without a
    // format of its own). A drawing style's own gap below the arrows is kept apart from the gap
    // above, and isn't written when it only follows it.
    const fmt: SmartFormat = { ...s.smart.fmt };
    const d = formatDefaults(doc);
    const ownBelow = prefsOf(doc).textGapBelow;
    for (const key of SPACING_FORMAT) {
      if (fmt[key] !== undefined) continue;
      if (key === 'textGapBelow' && (s.smart.fmt?.textGap !== undefined || ownBelow === null || ownBelow === undefined)) continue;
      fmt[key] = d[key];
    }
    // The sizes of its text and arrows too, so what is added later comes in at the new size.
    if (fmt.textSize === undefined && looks.textSize !== undefined && looks.resultsSize !== looks.textSize) fmt.resultsSize = looks.resultsSize;
    for (const key of SIZE_FORMAT) if (key !== 'resultsSize' && fmt[key] === undefined) fmt[key] = looks[key];
    const by = SIZE_FORMAT.filter((key) => fmt[key] !== undefined && (s.smart!.fmt?.[key] === undefined || s.smart!.fmt.byResize?.includes(key)));
    if (by.length) fmt.byResize = by;
    for (const key of [...SIZE_FORMAT, ...SPACING_FORMAT] as const) {
      if (fmt[key] !== undefined) fmt[key] = Math.round(fmt[key]! * k * 100) / 100;
    }
    // (no smaller than its text is made: scaleRun)
    for (const key of ['speciesSize', 'textSize', 'resultsSize'] as const) if (fmt[key] !== undefined) fmt[key] = Math.max(LEAST_TEXT, fmt[key]!);
    nextSmart = { ...s.smart, fmt: cleanFormat(fmt) };
  }
  const nextBox = frameBox(doc, nextFrame, m);
  doc.updateShape(id, { frame: nextFrame, ...(nextSmart ? { smart: nextSmart } : {}), ...(nextBox ?? {}) });
  return true;
}

// ---------------------------------------------------------------- following moves made by hand

/** Where the line from `p` (inside box r) towards `q` leaves r grown by `pad`. */
function leave(p: Vec, q: Vec, r: Rect, pad: number): Vec {
  const d = { x: q.x - p.x, y: q.y - p.y };
  const rr = { x1: r.x1 - pad, y1: r.y1 - pad, x2: r.x2 + pad, y2: r.y2 + pad };
  let t = 1;
  if (d.x > 0) t = Math.min(t, (rr.x2 - p.x) / d.x); else if (d.x < 0) t = Math.min(t, (rr.x1 - p.x) / d.x);
  if (d.y > 0) t = Math.min(t, (rr.y2 - p.y) / d.y); else if (d.y < 0) t = Math.min(t, (rr.y1 - p.y) / d.y);
  t = Math.max(0, t);
  return { x: p.x + d.x * t, y: p.y + d.y * t };
}

const mid = (r: Rect): Vec => ({ x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 });

/**
 * At the end of a change: in a Smart Scheme where a species was moved by hand (and its arrows
 * weren't), the arrows to and from it run between the species' new places, and the conditions
 * go with them. `lock`: Lock Structures is on, with the atoms it holds, so a scheme with such a structure is not laid out again for retyping, and none of its structures moves.
 */
export function refitSmart(doc: Doc, before: ReadonlyMap<string, Entity | null>, m: Measure, lock: ((atom: number) => boolean) | null = null): void {
  for (const s of [...doc.shapes.values()]) {
    if (!s.smart || !s.frame) continue;
    const f = s.frame;
    if (f.arrows.some((id) => before.has('r' + id))) continue;
    const mem = frameMembers(doc, f);
    let moved = false;
    for (const id of mem.atoms) if (before.has('a' + id)) { moved = true; break; }
    if (!moved) for (const id of mem.captions) if (before.has('c' + id)) { moved = true; break; }
    if (!moved) for (const id of mem.shapes) if (before.has('s' + id)) { moved = true; break; }
    if (!moved) continue;
    const keepStructures = !!lock && smartHoldsStructures(doc, m, s.id, lock);
    // only retyped (a species or a step's conditions, in the list or on the page), in a scheme
    // laid out tidily until then: laid out again, so its spacing stays even
    // (not laid out again under Lock Structures when it has a structure: laying out would move it)
    if (retypedTidy(doc, m, s.id, mem, before)) { if (!keepStructures) arrangeSmart(doc, m, s.id); continue; }
    const read = readSmart(doc, m, s.id);
    if (!read) continue;
    const gap = s.smart.fmt?.structGap ?? spacing(doc.style.bondLength, prefsOf(doc)).gap, goes = (it: Item) => !touchedItem(it, before) && !(keepStructures && it.atoms.length), rounds = roundsOf(doc, m, read, goes, before);
    // (found now, before the first of its steps has moved)
    if (read.slots.some((sl) => slotTouched(sl, before)) && read.links.some((l) => holdsBoxed(doc, l))) rounds();
    // round a cycle, every step's arrow follows one smooth path through all the species (once one
    // of them has moved: one only retyped or recolored leaves the arrows where they are)
    if (simpleLoop(s.smart, read)) {
      if (read.slots.some((sl) => slotMoved(doc, sl, before))) refitCycle(doc, read, gap, rounds, undefined, undefined, !!s.smart.reagentArrows, before, keepStructures);
      continue;
    }
    if (read.net) { refitNet(doc, read, gap, rounds, before, !!s.smart.reagentArrows, keepStructures); continue; }
    // (the first arrow of each later row comes from the row's left edge, not from the species before it)
    const per = read.chain && s.smart.layout === 'rows' ? s.smart.perRow ?? 3 : 0;
    for (const l of read.links) refitLink(doc, read, l, gap, rounds, before, keepStructures, per > 0 && l.from > 0 && l.from % per === 0);
  }
}

/** What is drawn round each structure of the drawing and the text beside that (shapesRound, textBeside), and the boxes round each step's reagents by its arrow (stepBoxes), found when first asked for: before what they are round has moved. */
type Rounds = () => { round: ReadonlyMap<string, readonly number[]>; beside: ReadonlyMap<string, readonly number[]>; items: readonly Item[]; boxes: ReadonlyMap<number, StepBox[]> };
/** `goes`: whether a reagent goes with its arrow; `before`: this change so far, which moved things: all is found as it was before it. */
function roundsOf(doc: Doc, m: Measure, read: Pick<SmartRead, 'slots' | 'links'>, goes: (it: Item) => boolean = () => true, before?: ReadonlyMap<string, Entity | null>): Rounds {
  let got: ReturnType<Rounds> | undefined;
  return () => (got ??= asBefore(doc, before, () => {
    const items = schemeItems(doc, m), round = shapesRound(doc, items);
    const beside = textBeside(doc, items, round);
    return { round, beside, items, boxes: stepBoxes(doc, items, round, beside, read, goes, before) };
  }));
}

/** Put an atom or a caption at `p`, for a moment (asBefore, which puts the repeat brackets that moved with atoms back with them). */
function placeAt(doc: Doc, kind: string, id: number, { x, y }: Vec): void {
  if (kind === 'a') doc.updateAtom(id, { x, y }); else doc.updateCaption(id, { x, y });
}

/** What `f` finds with everything this change (`before`) moved back where it was, for a moment: a species dragged into a box is not what the box is round. Call inside an edit. */
function asBefore<T>(doc: Doc, before: ReadonlyMap<string, Entity | null> | undefined, f: () => T): T {
  const back: (() => void)[] = [];
  for (const [key, e] of before ?? []) {
    const id = Number(key.slice(1));
    if (!e) continue;
    if (key[0] === 'a' || key[0] === 'c') {
      const was = e as Extract<Entity, { x: number; y: number }>, now = key[0] === 'a' ? doc.atoms.get(id) : doc.captions.get(id);
      if (!now || (now.x === was.x && now.y === was.y)) continue;
      placeAt(doc, key[0], id, was);
      back.push(() => placeAt(doc, key[0], id, now));
    } else if (key[0] === 's') {
      const now = doc.shapes.get(id), was = e as NonNullable<typeof now>;
      if (!now || (now.x1 === was.x1 && now.y1 === was.y1 && now.x2 === was.x2 && now.y2 === was.y2)) continue;
      const put = (s: typeof was) => doc.updateShape(id, { x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, ...(s.poly ? { poly: s.poly } : {}) });
      put(was);
      back.push(() => put(now));
    }
  }
  try { return f(); } finally { for (const put of back.reverse()) put(); }
}

/** Move what is drawn round a step's reagent and the text beside that by `d` with it: not what this change (`before`) moved already, nor the texts `own` that go by themselves. */
function moveRound(doc: Doc, rounds: Rounds, it: Item, d: Vec, own: ReadonlySet<string>, before?: ReadonlyMap<string, Entity | null>): void {
  if (!it.atoms.length) return;
  const { round, beside } = rounds(), ids = round.get(it.ref)?.filter((id) => !before?.has('s' + id));
  if (!ids?.length) return;
  moveShapesRound(doc, new Map([[it.ref, ids]]), it, d);
  moveTextBeside(doc, beside, it, d, (ref) => own.has(ref) || !!before?.has(ref));
}

/** Whether a step has something over or under its arrow that a box can be round, a drawn reagent or anything in a box's rectangle, or two things that a + can be between. */
const holdsBoxed = (doc: Doc, l: SmartLink): boolean => { const all = [...l.above, ...l.below, ...l.inside]; return l.above.length > 1 || l.below.length > 1 || all.some((it) => it.atoms.length > 0) || maybeBoxed(doc, all); };

/** The + signs typed on the page that no step reads as its own (`own`, by ref). */
const loosePlusses = (doc: Doc, items: readonly Item[], own: ReadonlySet<string>): Item[] => items.filter((it) => it.plus && it.caption !== undefined && !own.has(it.ref) && !doc.captions.get(it.caption)?.attach);

/** The boxes round each step's typed reagents, several of them or one in a group (boxesRoundStep), by its arrow: those that go with no single drawn reagent (moveRound), and were not moved by this change (`before`) already. A + between two reagents, in no box, is listed as one with no shape (id 0), but not one beside a drawn reagent's own box, which goes with that (`beside`, moveRound). */
function stepBoxes(doc: Doc, items: Item[], round: ReadonlyMap<string, readonly number[]>, beside: ReadonlyMap<string, readonly number[]>, read: Pick<SmartRead, 'slots' | 'links'>, goes: (it: Item) => boolean, before?: ReadonlyMap<string, Entity | null>): Map<number, StepBox[]> {
  const out = new Map<number, StepBox[]>(), seen = new Set([...round.values()].flat()), own = ownRefs(read), loose = loosePlusses(doc, items, own);
  // (with what every other step of the page reads too: another arrow's text in a box is no note of this one's. Of this arrow, what the
  // scheme has for it: a converted one's roles are read again from the page, which takes a note over its arrow for a reagent)
  let steps: ReturnType<typeof reactionSteps> | undefined;
  const everyRef = (arrow: number) => (steps ??= reactionSteps(doc, items), new Set([...own, ...steps.filter((x) => x.arrow.id !== arrow).flatMap(({ roles }) => [...roles.reactants, ...roles.products, ...roles.above, ...roles.below, ...(roles.inside ?? []), ...(roles.plusses ?? [])])]));
  const carried = new Set(read.links.flatMap((l) => [...l.above, ...l.below, ...l.inside]).filter((it) => it.atoms.length > 0 && goes(it)).flatMap((it) => beside.get(it.ref) ?? []));
  for (const l of read.links) {
    const going = [...l.above, ...l.below, ...l.inside].filter(goes), plusses = [l.above, l.below].flatMap((side) => joinedByPlus(side.filter(goes), loose, doc.style.bondLength)).filter((g) => g.length > 1)
      .map((g): StepBox => ({ id: 0, holds: g.flatMap((it) => (it.plus ? [] : [it.ref])), texts: g.flatMap((it) => (it.plus && !carried.has(it.caption!) ? [it.caption!] : [])), lines: [] }));
    if (!maybeBoxed(doc, going)) { if (plusses.length) out.set(l.arrow.id, plusses); continue; }
    const arrows = new Set([l.arrow.id, ...[...doc.arrows.values()].filter((x) => x.reagentFor === l.arrow.id).map((x) => x.id)]);
    const boxes = boxesRoundStep(doc, items, going, arrows, everyRef(l.arrow.id)).filter(({ id }) => !before?.has('s' + id) && !seen.has(id) && !!seen.add(id)), boxed = new Set(boxes.flatMap((b) => b.texts));
    out.set(l.arrow.id, [...boxes, ...plusses.map((p) => ({ ...p, texts: p.texts.filter((id) => !boxed.has(id)) }))]);
  }
  return out;
}
/** Move the boxes of a step's arrow (stepBoxes) as what they hold went. */
function moveStepBoxes(doc: Doc, rounds: Rounds, arrow: number, went: (ref: string) => Vec | undefined, together: Set<number>, before?: ReadonlyMap<string, Entity | null>): void {
  const { boxes, items } = rounds();
  // (a note in two boxes, one round the other, goes once)
  const done = new Set<string>(), moved = { has: (key: string) => done.has(key) || !!before?.has(key) };
  for (const b of boxes.get(arrow) ?? []) if (carryStepBox(doc, b, items, went, together, moved)) for (const t of b.texts) done.add('c' + t);
}

/** The refs of all a Smart Scheme's species and steps hold, which go where those do. */
const ownRefs = (read: Pick<SmartRead, 'slots' | 'links'>): Set<string> => new Set([...read.slots.flatMap((sl) => [...sl.items, ...sl.labels]), ...read.links.flatMap((l) => [...l.above, ...l.below, ...l.inside, ...l.plusses])].map((it) => it.ref));

/** Whether this change touched a condition: a typed one, a drawn reagent's atoms or a reagent placeholder. */
const touchedItem = (it: Item, before: ReadonlyMap<string, Entity | null>): boolean =>
  (it.caption !== undefined && before.has('c' + it.caption)) || it.atoms.some((id) => before.has('a' + id)) || (it.shape !== undefined && before.has('s' + it.shape));

/** One step's arrow run again between its two species where they are now, its conditions going with it (`keepStructures`: but for a drawn reagent, held by Lock Structures; `rowStart`: its first arrow in a row, whose tail stays at the row's left edge). */
function refitLink(doc: Doc, read: SmartRead, l: SmartLink, gap: number, rounds: Rounds, before: ReadonlyMap<string, Entity | null>, keepStructures = false, rowStart = false): void {
  const a = read.slots[l.from], b = read.slots[l.to];
  if (!a || !b) return;
  // a curved arrow (round a cycle) follows only a species that moved: one retyped, recolored
  // or given another atom stays where it is, its arcs where the layout put them
  const curved = !!l.arrow.sweep || !!l.arrow.bez?.length;
  if (curved && !slotMoved(doc, a, before) && !slotMoved(doc, b, before)) return;
  // a straight arrow whose species were neither moved nor changed stays as the layout put it (a
  // row's first arrow, which comes from the row's left edge, not from the species before it)
  if (!curved && !slotTouched(a, before) && !slotTouched(b, before)) return;
  const handled = (it: Item) => touchedItem(it, before);
  // conditions moved on their own were placed by hand: leave the step as it is
  if ([...l.above, ...l.below, ...l.inside].some(handled) && !a.items.some(handled) && !b.items.some(handled)) return;
  const pa = mid(a.box), pb = mid(b.box);
  const r = l.arrow;
  // an arc keeps its bend: its ends move to the boxes' edges facing each other
  const fwd = r.headStyle !== 'none' || r.tailStyle === 'none';
  const start = fwd ? r.tail : r.head, end = fwd ? r.head : r.tail;
  // (where it does come from there, left of every other species: not one run from the last one, nor from a species that itself starts a row)
  const edge = rowStart && !curved && end.x > start.x && read.slots.every((x, i) => i === l.from || i === l.to || start.x < mid(x.box).x);
  if (edge && !slotTouched(b, before)) return;
  const tail = edge ? { ...start } : leave(pa, pb, a.box, gap), head = leave(pb, edge ? start : pa, b.box, gap);
  const was = arrowMid(r);
  const next = fwd ? { tail, head } : { tail: head, head: tail };
  if (Math.hypot(next.tail.x - r.tail.x, next.tail.y - r.tail.y) + Math.hypot(next.head.x - r.head.x, next.head.y - r.head.y) < 1e-6) return;
  // (with what is drawn round them as they are now)
  const going = [...l.above, ...l.below, ...l.inside].filter((it) => !handled(it) && !(keepStructures && it.atoms.length));
  const boxed = holdsBoxed(doc, l), own = ownRefs(read);
  if (boxed) rounds();
  doc.updateArrow(r.id, next);
  const now = arrowMid({ ...r, ...next });
  const d = { x: now.x - was.x, y: now.y - was.y };
  // the conditions go with the arrow: typed ones, drawn reagents and reagent placeholders (not
  // one moved in this change already, dragged along with the species)
  const together = atomsOf(going);
  const move = structureMover(doc);
  for (const it of going) { moveRound(doc, rounds, it, d, own, before); moveItem(doc, it, d, together, move); }
  if (boxed) moveStepBoxes(doc, rounds, r.id, () => d, together, before);
  for (const x of [...doc.arrows.values()]) if (x.reagentFor === r.id && !before.has('r' + x.id)) doc.updateArrow(x.id, { tail: { x: x.tail.x + d.x, y: x.tail.y + d.y }, head: { x: x.head.x + d.x, y: x.head.y + d.y } });
}

/**
 * A cycle of several loops where a species moved: each loop it is in runs along its own smooth
 * path again, and the straight steps (ones two loops share, and the branches') follow their species.
 */
function refitNet(doc: Doc, read: SmartRead, gap: number, rounds: Rounds, before: ReadonlyMap<string, Entity | null>, defaultReagentArrows?: boolean, keepStructures = false): void {
  const net = read.net!;
  const moved = new Set(read.slots.flatMap((sl, i) => (slotMoved(doc, sl, before) ? [i] : [])));
  if (!moved.size) return;
  const uses = new Map<number, number>();
  for (const lp of net.loops) for (const li of lp.links) uses.set(li, (uses.get(li) ?? 0) + 1);
  const straight = (li: number) => uses.get(li) !== 1;
  for (const lp of net.loops) {
    if (!lp.slots.some((i) => moved.has(i))) continue;
    refitCycle(doc, { slots: lp.slots.map((i) => read.slots[i]), links: lp.links.map((i) => read.links[i]) }, gap, rounds, undefined, new Set(lp.links.flatMap((li, k) => (straight(li) ? [k] : []))), defaultReagentArrows, before, keepStructures);
  }
  read.links.forEach((l, li) => { if (straight(li) && (moved.has(l.from) || moved.has(l.to))) refitLink(doc, read, l, gap, rounds, before, keepStructures); });
}

/** Whether a Smart Scheme is one loop that its arrows go round in order (what Clean Up Cycle and the smooth path work on). */
function simpleLoop(data: SmartData, read: SmartRead): boolean {
  const n = read.slots.length;
  return data.layout === 'cycle' && !data.free && read.closed && read.chain && n >= 2 && read.links.length === n
    && read.links.every((l, k) => l.from === k && l.to === (k + 1) % n);
}

/** Move everything of a species by d (`move`: a structure with its repeat brackets, one mover for all the species moved). */
function shiftSlot(doc: Doc, slot: Slot, d: Vec, move: ReturnType<typeof structureMover>, round: ReadonlyMap<string, readonly number[]>, beside: ReadonlyMap<string, readonly number[]>): void {
  if (Math.hypot(d.x, d.y) < 1e-9) return;
  // (a box or brackets drawn round a species go with it, and the text beside them, unless it is the species' own)
  const own = new Set([...slot.items, ...slot.labels].map((it) => it.ref));
  for (const it of slot.items) { moveShapesRound(doc, round, it, d); moveTextBeside(doc, beside, it, d, (ref) => own.has(ref)); }
  const together = atomsOf([...slot.items, ...slot.labels]);
  for (const it of [...slot.items, ...slot.labels]) {
    if (it.atoms.length) move(it.atoms, d, together);
    if (it.caption !== undefined) { const c = doc.captions.get(it.caption); if (c) doc.updateCaption(c.id, { x: c.x + d.x, y: c.y + d.y }); }
    if (it.shape !== undefined) moveItemShape(doc, it.shape, d, together);
  }
  slot.box = { x1: slot.box.x1 + d.x, y1: slot.box.y1 + d.y, x2: slot.box.x2 + d.x, y2: slot.box.y2 + d.y };
}

/**
 * Clean Up Cycle: the species of a Smart Scheme's cycle go onto the upright ellipse that best fits
 * where they are now (each along the line from its middle), and the step arrows follow its arcs.
 * False when it isn't a single loop of three or more species. Call inside an edit.
 */
export function cleanUpCycle(doc: Doc, m: Measure, frameId: number): boolean {
  const data = doc.shapes.get(frameId)?.smart;
  const read = data && readSmart(doc, m, frameId);
  // several loops: every loop back onto its circle, joined as they are
  if (read?.net) return arrangeSmart(doc, m, frameId, undefined, meshPairs(read));
  if (!data || !read || !simpleLoop(data, read) || read.slots.length < 3) return false;
  const e = fitEllipse(read.slots.map((sl) => mid(sl.box)));
  if (!e) return false;
  const found = roundsOf(doc, m, read)(), { round } = found, beside = new Map(found.beside), move = structureMover(doc);
  // (a species of the cycle written as text has its own place on it, and a species' label goes with it alone)
  for (const sl of read.slots) for (const it of [...sl.items, ...sl.labels]) if (it.caption !== undefined) for (const [ref, ids] of beside) if (ids.includes(it.caption)) beside.set(ref, ids.filter((id) => id !== it.caption));
  const mids = read.slots.map((sl) => mid(sl.box));
  let places = placesOn(e, mids);
  const gap = data.fmt?.structGap ?? spacing(doc.style.bondLength, prefsOf(doc)).gap;
  // (species that changed places can be too large for their new ones: the ellipse grows until each has room beside the next)
  if (places.some((p, k) => dist(p, ontoEllipse(e, mids[k])) > 1e-6)) {
    const room = 2 * gap + doc.style.bondLength;
    const crowded = (k: number) => places.some((_, j) => {
      if (j <= k) return false;
      const a = read.slots[k].box, b = read.slots[j].box;
      return Math.abs(places[k].x - places[j].x) < (a.x2 - a.x1 + b.x2 - b.x1) / 2 + room && Math.abs(places[k].y - places[j].y) < (a.y2 - a.y1 + b.y2 - b.y1) / 2 + room;
    });
    // bounded: at most 40 steps, to about 45 times the size
    for (let i = 0; i < 40 && places.some((_, k) => crowded(k)); i++) {
      places = places.map((p) => add(e.c, mul(sub(p, e.c), 1.1)));
      e.rx *= 1.1;
      e.ry *= 1.1;
    }
  }
  for (const [k, sl] of read.slots.entries()) { const c = mid(sl.box), p = places[k]; shiftSlot(doc, sl, { x: p.x - c.x, y: p.y - c.y }, move, round, beside); }
  refitCycle(doc, read, gap, () => ({ ...found, beside }), e, undefined, !!data.reagentArrows);
  return true;
}

/**
 * A cycle where a species moved: the arrows of every step run along one smooth closed path through
 * all the species (so each arrow leaves a species the way the one before came in), their names and
 * what comes in and goes out going with them (not one this change, `before`, moved already).
 */
function refitCycle(doc: Doc, read: Pick<SmartRead, 'slots' | 'links'>, gap: number, rounds: Rounds, ellipse?: Ellipse, skip?: Set<number>, defaultReagentArrows?: boolean, before?: ReadonlyMap<string, Entity | null>, keepStructures = false): void {
  const n = read.slots.length, bond = doc.style.bondLength;
  const pts = read.slots.map((sl) => mid(sl.box));
  const boxes = read.slots.map((sl) => ({ x1: sl.box.x1 - gap, y1: sl.box.y1 - gap, x2: sl.box.x2 + gap, y2: sl.box.y2 + gap }));
  // (two species alone can't say which way round the loop goes: it goes on as its arrows, not one
  // bent by hand, went before, read along the step, whichever end has the head)
  const r0 = (read.links.find((l) => !l.arrow.bent) ?? read.links[0])?.arrow;
  const forward = r0 && (r0.headStyle !== 'none' || r0.tailStyle === 'none');
  const anticlockwise = n === 2 && !!r0 && cross(sub(r0.head, r0.tail), sub(arrowMid(r0), r0.tail)) * (forward ? 1 : -1) > 0;
  const curves = cycleCurves(pts, boxes, ellipse, anticlockwise);
  const centre = { x: pts.reduce((a, p) => a + p.x, 0) / n, y: pts.reduce((a, p) => a + p.y, 0) / n };
  const move = structureMover(doc), own = ownRefs(read);
  const boxed = read.links.some((l) => holdsBoxed(doc, l));
  if (boxed) rounds();
  read.links.forEach((l, k) => {
    const c = curves[k], r = l.arrow;
    if (!c || r.bent || skip?.has(k)) return;
    const oldPath = pathPoints(r);
    const goes = (it: Item) => !(before && touchedItem(it, before)) && !(keepStructures && it.atoms.length);
    const went = new Map<string, Vec>();
    const fwd = r.headStyle !== 'none' || r.tailStyle === 'none';
    const path = fwd ? c : [...c].reverse();
    const tail = path[0], head = path[path.length - 1];
    const next = { tail, head, sweep: 0, bez: bezFrom(tail, head, path), ellipse: undefined };
    doc.updateArrow(r.id, next);
    // what comes in and goes out on small arrows: back on the arrow, merging tangentially outside the loop
    const stepRA = r.step?.reagentArrows ?? defaultReagentArrows;
    const smalls = stepRA === false ? [] : [...doc.arrows.values()].filter((x) => x.reagentFor === r.id);
    const outward = (p: Vec, dir: Vec) => { const nrm = { x: -dir.y, y: dir.x }; return (nrm.x * (p.x - centre.x) + nrm.y * (p.y - centre.y)) >= 0 ? nrm : { x: dir.y, y: -dir.x }; };
    const placed = new Map<number, Vec>();
    const hasIn = smalls.some((s) => nearCurve(oldPath, s.head) < nearCurve(oldPath, s.tail));
    const hasOut = smalls.some((s) => nearCurve(oldPath, s.head) >= nearCurve(oldPath, s.tail));
    const hasBoth = hasIn && hasOut;
    for (const x of smalls) {
      // coming in (its head on the arrow) or going out (its tail on it)
      const coming = nearCurve(oldPath, x.head) < nearCurve(oldPath, x.tail);
      const span = curveLength(c);
      const delta = Math.min(0.34, Math.max(0.28, (1.8 * bond) / Math.max(span, 1e-6)));
      const touch = coming ? (hasBoth ? 0.45 : 0.5) : (hasBoth ? 0.55 : 0.5);
      const far = Math.max(0.04, Math.min(0.96, coming ? touch - delta : touch + delta));
      const at = (t: number, off: number) => { const { p, d: dir } = alongCurve(c, t); const o = outward(p, dir); return { x: p.x + o.x * off, y: p.y + o.y * off }; };
      const dd = 1.45 * bond;
      const oldFar = coming ? x.tail : x.head;
      const t2 = at(far, dd), { p: h2, d: tHat } = alongCurve(c, touch);
      const tl = coming ? t2 : h2, hd = coming ? h2 : t2;
      const chord = sub(hd, tl);
      const sweep = coming
        ? 2 * Math.atan2(cross(chord, tHat), dot(chord, tHat))
        : 2 * Math.atan2(cross(tHat, chord), dot(tHat, chord));
      doc.updateArrow(x.id, { tail: tl, head: hd, sweep, headStyle: coming ? 'none' : 'full' });
      placed.set(coming ? 0 : 1, { x: t2.x - oldFar.x, y: t2.y - oldFar.y });
    }
    // (typed ones, drawn reagents and reagent placeholders, but not one moved in this change
    // already, dragged along with the species)
    const going = (its: Item[]) => its.filter(goes);
    const together = atomsOf(going([...l.above, ...l.below, ...l.inside]));
    const moveAll = (its: Item[], by: Vec) => { for (const it of going(its)) { moveRound(doc, rounds, it, by, own, before); moveItem(doc, it, by, together, move); went.set(it.ref, by); } };
    // the step's name (and, without small arrows, what comes in and goes out) keeps its place
    // beside the middle of the arrow, turning as the arrow there turns
    const a0 = alongCurve(oldPath, 0.5), a1 = alongCurve(path, 0.5);
    const beside = (its: Item[]) => {
      const turned = (it: Item): Vec => {
        const cap = it.caption !== undefined ? doc.captions.get(it.caption) : undefined;
        // (a text by the point it is written from, a structure or a box by its middle)
        const p = cap ?? mid(it.box);
        const o = { x: p.x - a0.p.x, y: p.y - a0.p.y };
        const along = o.x * a0.d.x + o.y * a0.d.y, across = -o.x * a0.d.y + o.y * a0.d.x;
        return sub({ x: a1.p.x + along * a1.d.x - across * a1.d.y, y: a1.p.y + along * a1.d.y + across * a1.d.x }, p);
      };
      const all = going(its), by = new Map(all.map((it) => [it.ref, turned(it)]));
      // (reagents written on one line with a + between them stay on it)
      if (boxed) for (const { id, holds } of rounds().boxes.get(r.id) ?? []) {
        const ds = id ? [] : holds.flatMap((ref) => by.get(ref) ?? []);
        for (const ref of ds.length ? holds : []) if (by.has(ref)) by.set(ref, mul(ds.reduce((p, q) => add(p, q)), 1 / ds.length));
      }
      for (const it of all) {
        const d = by.get(it.ref)!;
        moveRound(doc, rounds, it, d, own, before);
        moveItem(doc, it, d, together, move);
        went.set(it.ref, d);
      }
    };
    if (placed.has(0)) moveAll(l.above, placed.get(0)!); else beside(l.above);
    if (placed.has(1)) moveAll(l.below, placed.get(1)!); else beside(l.below);
    beside(l.inside);
    if (boxed) moveStepBoxes(doc, rounds, r.id, (ref) => went.get(ref), together, before);
  });
}

/** How near p comes to a run of cubic pieces. */
function nearCurve(c: Vec[], p: Vec): number {
  let best = Infinity;
  for (let i = 0; i <= 40; i++) { const q = alongCurve(c, i / 40).p; best = Math.min(best, Math.hypot(q.x - p.x, q.y - p.y)); }
  return best;
}

function curveLength(c: Vec[]): number {
  let s = 0, prev = c[0];
  for (let i = 1; i <= 40; i++) { const q = alongCurve(c, i / 40).p; s += Math.hypot(q.x - prev.x, q.y - prev.y); prev = q; }
  return s;
}

/**
 * Whether the change to a Smart Scheme's members was only text retyped where it stood, and the
 * scheme was laid out tidily before it (worked out with the old text put back for a moment).
 */
function retypedTidy(doc: Doc, m: Measure, frameId: number, mem: Selection, before: ReadonlyMap<string, Entity | null>): boolean {
  for (const id of mem.atoms) if (before.has('a' + id)) return false;
  for (const id of mem.shapes) if (before.has('s' + id)) return false;
  const old: [number, TextRun[]][] = [];
  for (const id of mem.captions) {
    if (!before.has('c' + id)) continue;
    const was = before.get('c' + id) as Caption | null, c = doc.captions.get(id);
    if (!was || !c || Math.hypot(c.x - was.x, c.y - was.y) > 1e-6) return false;
    if (JSON.stringify(c.runs) !== JSON.stringify(was.runs)) old.push([id, was.runs]);
  }
  if (!old.length) return false;
  const now = old.map(([id]) => doc.captions.get(id)!.runs);
  for (const [id, runs] of old) doc.updateCaption(id, { runs });
  const tidy = smartIsTidy(doc, m, frameId);
  old.forEach(([id], i) => doc.updateCaption(id, { runs: now[i] }));
  return tidy;
}

/** Anything of a slot (its items or labels) changed in this edit: moved, retyped or recolored. */
function slotTouched(slot: Slot, before: ReadonlyMap<string, Entity | null>): boolean {
  return [...slot.items, ...slot.labels].some((it) => it.atoms.some((id) => before.has('a' + id))
    || (it.caption !== undefined && before.has('c' + it.caption)) || (it.shape !== undefined && before.has('s' + it.shape)));
}

/** Whether something of a species was moved in the change (not just retyped or restyled). */
function slotMoved(doc: Doc, slot: Slot, before: ReadonlyMap<string, Entity | null>): boolean {
  const shifted = (x: number, y: number, was: { x: number; y: number } | null | undefined) => !!was && Math.hypot(x - was.x, y - was.y) > 1e-6;
  for (const it of [...slot.items, ...slot.labels]) {
    for (const id of it.atoms) {
      if (!before.has('a' + id)) continue;
      const a = doc.atoms.get(id), was = before.get('a' + id) as { x: number; y: number } | null;
      if (a && shifted(a.x, a.y, was)) return true;
    }
    if (it.caption !== undefined && before.has('c' + it.caption)) {
      const c = doc.captions.get(it.caption), was = before.get('c' + it.caption) as { x: number; y: number } | null;
      if (c && shifted(c.x, c.y, was)) return true;
    }
    if (it.shape !== undefined && before.has('s' + it.shape)) {
      const h = doc.shapes.get(it.shape), was = before.get('s' + it.shape) as { x1: number; y1: number; x2: number; y2: number } | null;
      if (h && was && (shifted(h.x1, h.y1, { x: was.x1, y: was.y1 }) || shifted(h.x2, h.y2, { x: was.x2, y: was.y2 }))) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------- what shows while it is selected

export interface SmartMarks {
  /** A dashed box round each species, with its number. */
  boxes: Rect[];
  /**
   * Where a + adds a slot: after slot `after` (−1: before the first), on step `link` in a cycle of
   * several loops or a scheme that branches. `lead`: a new species leading into slot `after` (a
   * new start for a route of a scheme that branches).
   */
  adds: { at: Vec; after: number; link?: number; lead?: boolean }[];
}

/** Where a + off a picked species starts a branch: `from` the species' edge, `at` the +, on `side` of its route. */
export interface BranchSpot { from: Vec; at: Vec; side: 1 | -1 }

/**
 * The two + buttons shown beside a species picked in a scheme that runs in a line, down the page
 * or as a tree: each starts a branch leading away from it on that side. None for a cycle.
 */
export function branchSpots(doc: Doc, m: Measure, frameId: number, slot: number): BranchSpot[] {
  const s = doc.shapes.get(frameId);
  const read = readSmart(doc, m, frameId);
  const sl = read?.slots[slot];
  if (!s?.smart || !read || !sl || read.net || read.closed || !(read.chain || read.tree)) return [];
  const layout = smartLayoutOf(s.smart, read);
  if (layout === 'cycle' || smartIsFree(s.smart, read)) return [];
  const L = doc.style.bondLength, g = s.smart.fmt?.structGap ?? spacing(L, prefsOf(doc)).gap;
  const c = mid(sl.box), hw = (sl.box.x2 - sl.box.x1) / 2, hh = (sl.box.y2 - sl.box.y1) / 2;
  const reach = g + 1.5 * L;
  return ([1, -1] as const).map((side) => {
    if (layout === 'down') return { side, from: { x: c.x + side * (hw + g), y: c.y }, at: { x: c.x + side * (hw + reach), y: c.y } };
    if (layout === 'tree') return { side, from: { x: c.x + hw + g, y: c.y + side * hh * 0.5 }, at: { x: c.x + hw + reach, y: c.y + side * (hh + 0.9 * L) } };
    return { side, from: { x: c.x, y: c.y + side * (hh + g) }, at: { x: c.x, y: c.y + side * (hh + reach) } };
  });
}

/**
 * How far from `p` (a step's arrow's middle) along `dir` its + goes: `least`, or past the step's
 * conditions where they are that way, so the + isn't on them.
 */
function clearOfConditions(p: Vec, dir: Vec, l: Pick<SmartLink, 'above' | 'below' | 'inside'>, L: number, least: number): number {
  let t = least;
  for (const it of [...l.above, ...l.below, ...l.inside]) {
    const c = mid(it.box);
    const along = (c.x - p.x) * dir.x + (c.y - p.y) * dir.y;
    const half = Math.abs(dir.x) * (it.box.x2 - it.box.x1) / 2 + Math.abs(dir.y) * (it.box.y2 - it.box.y1) / 2;
    if (along > -half) t = Math.max(t, along + half + 0.6 * L);
  }
  return t;
}

/** The dashed boxes and + buttons shown on a selected Smart Scheme. */
export function smartMarks(doc: Doc, m: Measure, frameId: number): SmartMarks | null {
  const read = readSmart(doc, m, frameId);
  const s = doc.shapes.get(frameId);
  if (!read || !s) return null;
  const L = doc.style.bondLength, g = 0.2 * L;
  const boxes = read.slots.map((sl) => {
    let b = sl.box;
    for (const it of sl.labels) b = { x1: Math.min(b.x1, it.box.x1), y1: Math.min(b.y1, it.box.y1), x2: Math.max(b.x2, it.box.x2), y2: Math.max(b.y2, it.box.y2) };
    return { x1: b.x1 - g, y1: b.y1 - g, x2: b.x2 + g, y2: b.y2 + g };
  });
  const adds: SmartMarks['adds'] = [];
  // (a + is clear where no arrow passes close by, no species and no other step's conditions are under it,
  // and no other + is beside it: in a tight snake turn the next row's arrow, species or conditions can be
  // where the first choice falls)
  const segs = read.links.map((l) => ({ a: l.arrow.tail, b: l.arrow.head }));
  const near = (p: Vec, q: { a: Vec; b: Vec }) => {
    const d = { x: q.b.x - q.a.x, y: q.b.y - q.a.y }, n2 = d.x * d.x + d.y * d.y || 1;
    const t = Math.max(0, Math.min(1, ((p.x - q.a.x) * d.x + (p.y - q.a.y) * d.y) / n2));
    return Math.hypot(p.x - q.a.x - d.x * t, p.y - q.a.y - d.y * t);
  };
  const conds = read.links.map((l) => [...l.above, ...l.below, ...l.inside].map((it) => it.box));
  const over = (p: Vec, b: Rect) => p.x > b.x1 - 0.3 * L && p.x < b.x2 + 0.3 * L && p.y > b.y1 - 0.3 * L && p.y < b.y2 + 0.3 * L;
  /** `own`: the step whose + this is (its own conditions are cleared along the way, see clearOfConditions); `more`: + buttons still to be added. */
  const clear = (p: Vec, own = -1, more: readonly { at: Vec }[] = []) => !segs.some((q) => near(p, q) < 0.7 * L - 1e-6)
    && !boxes.some((b) => over(p, b)) && !conds.some((cs, k) => k !== own && cs.some((b) => over(p, b)))
    && ![...adds, ...more].some((x) => Math.hypot(x.at.x - p.x, x.at.y - p.y) < 0.9 * L);
  if (read.net) {
    // a + on every step, just outside its own loop; where two loops face each other (or share the
    // step) there is no outside, so it sits on the arrow, nearer its start in one loop and its end in the other
    const net = read.net;
    // (on the curve itself: its Bézier pieces, not the straight lines between their control points)
    const along = (r: Arrow, t: number): Vec => {
      const pts = pathPoints(r);
      return bezPathAt(pts, t * ((pts.length - 1) / 3));
    };
    read.links.forEach((l, li) => {
      const mine = net.loops.filter((x) => x.links.includes(li));
      const mesh = net.joins.find((j) => j.kind === 'mesh' && (j.a === li || j.b === li));
      if (mine.length !== 1 || mesh) {
        const fwd = l.arrow.headStyle !== 'none' || l.arrow.tailStyle === 'none';
        const t = mesh && mesh.kind === 'mesh' && mesh.b === li ? 0.75 : 0.25;
        adds.push({ at: along(l.arrow, fwd ? t : 1 - t), after: l.from, link: li });
        return;
      }
      const p = arrowMid(l.arrow), c = loopCentre(read, mine[0].slots);
      const len = Math.hypot(p.x - c.x, p.y - c.y) || 1;
      const dir = { x: (p.x - c.x) / len, y: (p.y - c.y) / len };
      // (past the step's conditions when they are on the outside, as on a cycle of one loop)
      const t = clearOfConditions(p, dir, l, L, 0.8 * L);
      adds.push({ at: { x: p.x + dir.x * t, y: p.y + dir.y * t }, after: l.from, link: li });
    });
    return { boxes, adds };
  }
  if (read.tree) {
    // a + on every step, beside its arrow past its conditions (under an arrow across the page), and
    // one beyond each end: after a species nothing leads on from, before one nothing leads into
    const snap = (d: Vec): Vec => (Math.abs(d.x) >= Math.abs(d.y) ? { x: Math.sign(d.x) || 1, y: 0 } : { x: 0, y: Math.sign(d.y) || 1 });
    const edge = (b: Rect, d: Vec): Vec => ({ x: mid(b).x + d.x * ((b.x2 - b.x1) / 2 + 0.9 * L), y: mid(b).y + d.y * ((b.y2 - b.y1) / 2 + 0.9 * L) });
    read.links.forEach((l, li) => {
      const p = arrowMid(l.arrow), f = arrowFrame(l.arrow);
      const dir = { x: -f.n.x, y: -f.n.y };
      const t = clearOfConditions(p, dir, l, L, 0.7 * L);
      adds.push({ at: { x: p.x + dir.x * t, y: p.y + dir.y * t }, after: l.from, link: li });
    });
    // (an end's + goes on from the way its step leads; where an arrow or a species is in the way, across the page or down it instead)
    const beyond = (k: number, first: Vec, back: boolean): Vec | null => {
      const f = back ? -1 : 1;
      for (const d of [first, { x: f, y: 0 }, { x: 0, y: f }, { x: 0, y: -f }]) { const p = edge(boxes[k], d); if (clear(p)) return p; }
      return null;
    };
    read.slots.forEach((_, k) => {
      const into = read.links.find((l) => l.to === k), out = read.links.find((l) => l.from === k);
      if (!out && into) { const at = beyond(k, snap(arrowFrame(into.arrow).u), false); if (at) adds.push({ at, after: k }); }
      if (!into && out) { const u = arrowFrame(out.arrow).u; const at = beyond(k, snap({ x: -u.x, y: -u.y }), true); if (at) adds.push({ at, after: k, lead: true }); }
    });
    return { boxes, adds };
  }
  if (!read.chain || !boxes.length) return { boxes, adds };
  const all = boxes.reduce((a, b) => ({ x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1), x2: Math.max(a.x2, b.x2), y2: Math.max(a.y2, b.y2) }));
  const centre = mid(all);
  const cycle = s.smart?.layout === 'cycle';
  // a + after the last species, for the next step, and one before the first species, for a new start
  // (worked out first, so that the steps' + buttons keep clear of them)
  const ends: SmartMarks['adds'] = [];
  if (!read.closed && read.slots.length) {
    const last = boxes[boxes.length - 1], prev = boxes[boxes.length - 2];
    const d = prev ? { x: mid(last).x - mid(prev).x, y: mid(last).y - mid(prev).y } : { x: 1, y: 0 };
    const horiz = Math.abs(d.x) >= Math.abs(d.y);
    ends.push({ at: horiz ? { x: (d.x >= 0 ? last.x2 : last.x1) + Math.sign(d.x || 1) * 0.9 * L, y: mid(last).y } : { x: mid(last).x, y: last.y2 + 0.9 * L }, after: read.slots.length - 1 });
    const head = boxes[0], second = boxes[1];
    if (second) {
      const e = { x: mid(second).x - mid(head).x, y: mid(second).y - mid(head).y };
      const across = Math.abs(e.x) >= Math.abs(e.y);
      ends.push({ at: across ? { x: (e.x >= 0 ? head.x1 : head.x2) - Math.sign(e.x || 1) * 0.9 * L, y: mid(head).y } : { x: mid(head).x, y: (e.y >= 0 ? head.y1 : head.y2) - Math.sign(e.y || 1) * 0.9 * L }, after: -1 });
    }
  }
  read.links.forEach((l, k) => {
    const p = arrowMid(l.arrow);
    // past the step's conditions, away from the middle of a cycle, or beside the arrow (as the tree
    // has it: under an arrow across the page, beside one down it)
    const f = arrowFrame(l.arrow);
    let dir = cycle ? { x: p.x - centre.x, y: p.y - centre.y } : { x: -f.n.x, y: -f.n.y };
    const len = Math.hypot(dir.x, dir.y) || 1;
    dir = { x: dir.x / len, y: dir.y / len };
    // (close to the arrow, unless its conditions are in the way: then past them, in a cycle too)
    const at = (d: Vec) => { const t = clearOfConditions(p, d, l, L, 0.7 * L); return { t, at: { x: p.x + d.x * t, y: p.y + d.y * t } }; };
    let pick = at(dir);
    // the arrow's other side when this one is taken (a species, another step's arrow or conditions, or
    // another +), or when the conditions are only on this side and push the + far from its arrow
    const other = at({ x: -dir.x, y: -dir.y });
    if (clear(other.at, k, ends) && (!clear(pick.at, k, ends) || other.t + 0.5 * L < pick.t)) pick = other;
    adds.push({ at: pick.at, after: k });
  });
  adds.push(...ends);
  return { boxes, adds };
}

/** Text boxes that are a Smart Scheme's species, for "Read as" and other per-caption checks. */
export function isSmartCaption(doc: Doc, c: Caption): boolean {
  return smartFrameOf(doc, 'caption', c.id) !== null;
}
