// Slide transitions and animations, as in PowerPoint but only the calm, basic ones:
// transitions Fade, Push, Wipe, Cover and Morph; animations Appear, Fade, Wipe and Fly In (and the
// same four going out), the emphasis effects Pulse, Grow/Shrink, Spin, Transparency and Colour
// Change, which act on something already showing and leave it changed, and motion paths, which
// move it along a line, arc or path of your own and leave it there. Each has its own speed (how
// long it takes) and delay, and an animation starts on a click, with the one before it, or after
// the one before it, or (a trigger) when something on the slide is clicked in the show. Text can
// come in one paragraph at a time.
//
// What moves is one of the parts a slide is saved to PowerPoint as (see splitSlide): a title or
// text box, a picture, a shape, a table, or a structure or scheme with everything round it. So an
// animation on a reagent written above an arrow moves the whole scheme, in the app and in
// PowerPoint alike.
//
// Both are saved in the PowerPoint file as PowerPoint's own transitions and animations, so they
// play there too, and they are read back from PowerPoint files (other kinds come in as Fade).

import { dmlFraction } from '../io/dml-color';
import type { AtomsGone, Doc, Media } from '../model';
import type { Rect } from '../geom';

/** A video or sound on a slide, for the slide's timing: its PowerPoint shape and how it plays. */
export interface MediaTiming { spid: number; media: Media }
import type { Selection } from '../editor/editor';
import { partBox, reachBeside, splitSlide, structureBeside } from './split-slide';
import { plainText } from '../richtext';
import { SAME_VIEW, viewBetween } from './turn3d';
import { minOf, pushAll } from '../io/min-max';
import { xmlChars } from '../io/xml';

// ---------------------------------------------------------------- transitions

/** Which way a transition moves: the new slide comes in travelling this way (left: in from the right). */
export type Dir = 'left' | 'right' | 'up' | 'down';

/** Morph: things on both slides move, grow and shrink from where they were to where they are now; the rest fade. */
export type TransitionKind = 'none' | 'fade' | 'push' | 'wipe' | 'cover' | 'morph';

export interface Transition {
  kind: TransitionKind;
  /** Push, Wipe and Cover: the way the new slide travels. */
  dir?: Dir;
  /** How long it takes, in seconds. */
  dur: number;
  /** Go on to the next slide by itself after this many seconds (as well as on a click). */
  advanceAfter?: number;
}

export const TRANSITIONS: { id: TransitionKind; name: string; dirs: boolean }[] = [
  { id: 'none', name: 'None', dirs: false },
  { id: 'fade', name: 'Fade', dirs: false },
  { id: 'push', name: 'Push', dirs: true },
  { id: 'wipe', name: 'Wipe', dirs: true },
  { id: 'cover', name: 'Cover', dirs: true },
  { id: 'morph', name: 'Morph', dirs: false },
];

/** The directions, named as PowerPoint's Effect Options name them (by where the new slide comes from). */
export const DIRS: { id: Dir; name: string }[] = [
  { id: 'left', name: 'From Right' },
  { id: 'right', name: 'From Left' },
  { id: 'up', name: 'From Bottom' },
  { id: 'down', name: 'From Top' },
];

/** Speeds offered by name; any other number of seconds can be typed. */
export const SPEEDS: { name: string; dur: number }[] = [
  { name: 'Very fast', dur: 0.25 },
  { name: 'Fast', dur: 0.5 },
  { name: 'Medium', dur: 1 },
  { name: 'Slow', dur: 2 },
  { name: 'Very slow', dur: 3 },
];

export const DEFAULT_TRANSITION_DUR = 0.7;

// ---------------------------------------------------------------- animations

/** `camera`: on a canvas slide, the show moves on to a keyframe (see canvas.ts); it moves no object. */
export type Effect = 'appear' | 'fade' | 'wipe' | 'fly' | Emphasis | 'path' | 'camera';
/** Effects that change something already showing (PowerPoint's Emphasis effects). */
export type Emphasis = 'pulse' | 'grow' | 'spin' | 'transparency' | 'colour' | 'turn3d';
export type Side = 'left' | 'right' | 'top' | 'bottom';

export const EFFECTS: { id: Effect; name: string; sides: boolean; emph?: boolean }[] = [
  { id: 'appear', name: 'Appear', sides: false },
  { id: 'fade', name: 'Fade', sides: false },
  { id: 'wipe', name: 'Wipe', sides: true },
  { id: 'fly', name: 'Fly', sides: true },
  { id: 'pulse', name: 'Pulse', sides: false, emph: true },
  { id: 'grow', name: 'Grow/Shrink', sides: false, emph: true },
  { id: 'spin', name: 'Spin', sides: false, emph: true },
  { id: 'transparency', name: 'Transparency', sides: false, emph: true },
  { id: 'colour', name: 'Color Change', sides: false, emph: true },
  { id: 'turn3d', name: '3-D Rotation', sides: false, emph: true },
];

/** The keyframe moves, as the ribbon offers them. */
export const MOVES: { id: CameraMove; name: string; tip: string }[] = [
  { id: 'pan', name: 'Pan', tip: 'the view glides straight to the next keyframe, zooming as it goes' },
  { id: 'fly', name: 'Fly-over', tip: 'the view pulls back on the way, so the audience sees where it is going; for long jumps and detours' },
  { id: 'fade', name: 'Fade', tip: 'the next keyframe fades in over this one; for jumping somewhere unrelated' },
  { id: 'cut', name: 'Cut', tip: 'straight to the next keyframe' },
];

export const isEmphasis = (e: Effect): e is Emphasis => e === 'pulse' || e === 'grow' || e === 'spin' || e === 'transparency' || e === 'colour' || e === 'turn3d';
/** Effects that act on something already showing and leave it showing: emphasis and motion paths. */
export const keepsShowing = (e: Effect): boolean => isEmphasis(e) || e === 'path';

/** What an emphasis effect does when its settings aren't given: half as big again, a whole turn, half see-through, red. */
export const EMPH_DEFAULTS = { scale: 1.5, turn: 360, opacity: 0.5, color: '#e53935' };

export const SIDES: { id: Side; name: string }[] = [
  { id: 'bottom', name: 'From Bottom' },
  { id: 'left', name: 'From Left' },
  { id: 'right', name: 'From Right' },
  { id: 'top', name: 'From Top' },
];

/**
 * What an animation moves: any object of the part (a structure is named by one of its atoms). A
 * highlight is named by one of its atoms (or, with `bond`, one of its bonds when it has no atoms).
 */
export interface AnimTarget {
  kind: 'caption' | 'shape' | 'atom' | 'arrow' | 'highlight' | 'keyframe';
  id: number;
  bond?: boolean;
  /** One paragraph of a text box (counted from 0), for text that comes in a paragraph at a time. */
  para?: number;
}

/** A name for a target, the same for the same object (triggers are kept by it). */
export const targetKey = (t: AnimTarget): string => `${t.kind} ${t.bond ? 'b' : ''}${t.id}`;

export interface Anim {
  target: AnimTarget;
  effect: Effect;
  /** Going out (the object disappears) rather than coming in. */
  exit?: boolean;
  /** Wipe and Fly: the side it comes in from (or goes out to). */
  from?: Side;
  /** On a click, with the animation before it, or after the one before it has finished. */
  start: 'click' | 'with' | 'after';
  /** How long it takes, in seconds (Appear takes none). */
  dur: number;
  /** Seconds to wait before it starts. */
  delay: number;
  /** Grow/Shrink: the size it ends at, as a multiple (1.5 grows by half, 0.5 shrinks to half). */
  scale?: number;
  /** Spin: degrees it turns, clockwise (negative: anticlockwise). */
  turn?: number;
  /** Transparency: how see-through it ends, 0 (solid) to 1 (gone). */
  opacity?: number;
  /** Colour Change: the colour it ends (a shape's fill, text's colour, a structure's lines and labels). */
  color?: string;
  /**
   * Turn in 3-D: the key view a structure turns to, as a turn of the structure as drawn on the
   * slide (3 × 3, row by row; see turn3d.ts). It turns from the view the one before left it in.
   */
  view?: number[];
  /**
   * A motion path: where it goes, as PowerPoint writes paths (M, L and C, then E), in fractions of
   * the slide's width and height from where it is; and which of the ready-made paths it is.
   */
  path?: string;
  pathKind?: PathKind;
  /**
   * A trigger: it plays when this object is clicked in the slide show, not in the slide's own
   * order (each click on it plays its next click's worth).
   */
  trigger?: AnimTarget;
  /** Text: each paragraph comes in (or goes, or is emphasised) on its own, one after another. */
  byPara?: boolean;
  /** The last paragraph first (PowerPoint's Reverse Order), with byPara. */
  lastFirst?: boolean;
  /** A keyframe move (`camera`): how the view gets there, and whether its time follows the distance. */
  move?: CameraMove;
  byDistance?: boolean;
  /** A keyframe move back from a detour to the keyframe on the main route it left. */
  back?: boolean;
  /**
   * Only on the slide show's own copies (wholeOnParas), never saved: an effect on a whole text box
   * put on each of its paragraphs, so Grow/Shrink, Pulse and Spin grow and turn it about the whole
   * box's middle, not each paragraph's own.
   */
  wholeBox?: boolean;
}

/** How a canvas slide's view moves to the next keyframe: a glide, a glide that pulls back on the way, a cross-fade, or straight there. */
export type CameraMove = 'pan' | 'fly' | 'fade' | 'cut';

export const DEFAULT_ANIM_DUR = 0.5;

/** A new animation on a target: on a click, half a second, as PowerPoint starts one. */
export function newAnim(target: AnimTarget, effect: Effect, exit = false): Anim {
  if (effect === 'path') return { target, effect, start: 'click', dur: 2, delay: 0, pathKind: 'down', path: presetPath('down', { w: 960, h: 540 }) };
  if (isEmphasis(effect)) {
    // PowerPoint's own lengths: a quick pulse, two seconds for the rest
    const extra = effect === 'grow' ? { scale: EMPH_DEFAULTS.scale } : effect === 'spin' ? { turn: EMPH_DEFAULTS.turn } : effect === 'transparency' ? { opacity: EMPH_DEFAULTS.opacity } : effect === 'colour' ? { color: EMPH_DEFAULTS.color } : {};
    return { target, effect, start: 'click', dur: effect === 'pulse' ? DEFAULT_ANIM_DUR : 2, delay: 0, ...extra };
  }
  return { target, effect, ...(exit ? { exit } : {}), ...(effect === 'wipe' || effect === 'fly' ? { from: 'bottom' as Side } : {}), start: 'click', dur: effect === 'appear' ? 0 : DEFAULT_ANIM_DUR, delay: 0 };
}

export function animName(a: Anim): string {
  if (a.effect === 'camera') return `${MOVES.find((m) => m.id === (a.move ?? 'pan'))?.name ?? 'Pan'} ${a.back ? 'back ' : ''}to keyframe`;
  if (a.effect === 'path') return `${PATHS.find((p) => p.id === a.pathKind)?.name ?? 'Custom Path'} (motion path)`;
  const e = EFFECTS.find((x) => x.id === a.effect)!.name;
  if (isEmphasis(a.effect)) return e;
  if (a.exit) return a.effect === 'appear' ? 'Disappear' : a.effect === 'fly' ? 'Fly Out' : `${e} Out`;
  return a.effect === 'fly' ? 'Fly In' : e;
}

// ---------------------------------------------------------------- motion paths

export type PathKind = 'down' | 'up' | 'left' | 'right' | 'arc' | 'turn' | 'circle' | 'square' | 'loop' | 'wave' | 'custom';

/** The ready-made motion paths, as PowerPoint's gallery has them (Lines, Arcs, Turns, Shapes, Loops). */
export const PATHS: { id: PathKind; name: string; tip: string }[] = [
  { id: 'down', name: 'Lines: Down', tip: 'straight down' },
  { id: 'up', name: 'Lines: Up', tip: 'straight up' },
  { id: 'left', name: 'Lines: Left', tip: 'straight to the left' },
  { id: 'right', name: 'Lines: Right', tip: 'straight to the right' },
  { id: 'arc', name: 'Arc', tip: 'in an arc, down and back up to the right' },
  { id: 'turn', name: 'Turn', tip: 'to the right, then around a corner and down' },
  { id: 'circle', name: 'Circle', tip: 'around in a circle, back to where it started' },
  { id: 'square', name: 'Square', tip: 'around a square, back to where it started' },
  { id: 'loop', name: 'Loop', tip: 'to the right with a loop in the center' },
  { id: 'wave', name: 'Wave', tip: 'to the right in a wave' },
  { id: 'custom', name: 'Custom Path', tip: 'along a custom path drawn on the slide' },
];

const f4 = (v: number) => String(+v.toFixed(5));

/** A path through points in slide points, from the first, as PowerPoint writes it (fractions of the slide). */
export function pathThrough(pts: { x: number; y: number }[], size: { w: number; h: number }): string {
  if (pts.length < 2) return 'M 0 0 E';
  const o = pts[0];
  return `M 0 0 ${pts.slice(1).map((p) => `L ${f4((p.x - o.x) / size.w)} ${f4((p.y - o.y) / size.h)}`).join(' ')} E`;
}

/** A ready-made path for a slide of this size (lines a quarter of the slide; circles round). */
export function presetPath(kind: PathKind, size: { w: number; h: number }): string {
  const W = size.w, H = size.h;
  const r = 0.12 * Math.min(W, H), L = 0.25 * Math.min(W, H) * 1.4;
  const X = (v: number) => f4(v / W), Y = (v: number) => f4(v / H);
  const k = 0.5523 * r;
  switch (kind) {
    case 'down': return `M 0 0 L 0 ${Y(L)} E`;
    case 'up': return `M 0 0 L 0 ${Y(-L)} E`;
    case 'left': return `M 0 0 L ${X(-L)} 0 E`;
    case 'right': return `M 0 0 L ${X(L)} 0 E`;
    case 'arc': return `M 0 0 C 0 ${Y(0.9 * L)} ${X(L)} ${Y(0.9 * L)} ${X(L)} 0 E`;
    case 'turn': return `M 0 0 L ${X(0.6 * L)} 0 C ${X(0.85 * L)} 0 ${X(L)} ${Y(0.15 * L)} ${X(L)} ${Y(0.4 * L)} L ${X(L)} ${Y(L)} E`;
    case 'circle':
      // round from the top of a circle whose top is where it starts
      return `M 0 0 C ${X(k)} 0 ${X(r)} ${Y(r - k)} ${X(r)} ${Y(r)} C ${X(r)} ${Y(r + k)} ${X(k)} ${Y(2 * r)} 0 ${Y(2 * r)} ` +
        `C ${X(-k)} ${Y(2 * r)} ${X(-r)} ${Y(r + k)} ${X(-r)} ${Y(r)} C ${X(-r)} ${Y(r - k)} ${X(-k)} 0 0 0 Z E`;
    case 'square': return `M 0 0 L ${X(2 * r)} 0 L ${X(2 * r)} ${Y(2 * r)} L 0 ${Y(2 * r)} L 0 0 Z E`;
    case 'loop':
      return `M 0 0 C ${X(0.5 * L)} 0 ${X(0.75 * L)} ${Y(-0.4 * L)} ${X(0.5 * L)} ${Y(-0.45 * L)} C ${X(0.25 * L)} ${Y(-0.4 * L)} ${X(0.5 * L)} 0 ${X(L)} 0 E`;
    case 'wave': {
      const q = L / 4, a = 0.12 * L;
      return `M 0 0 C ${X(q / 2)} ${Y(-a)} ${X(q * 1.5)} ${Y(-a)} ${X(2 * q)} 0 C ${X(q * 2.5)} ${Y(a)} ${X(q * 3.5)} ${Y(a)} ${X(4 * q)} 0 E`;
    }
    default: return `M 0 0 L ${X(L)} ${Y(L / 2)} E`;
  }
}

/** A path's points, as fractions of the slide: its corners, and points along its curves. */
export function pathPoints(path: string): { x: number; y: number }[] {
  const tok = path.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z]/g) ?? [];
  const out: { x: number; y: number }[] = [];
  let cur = { x: 0, y: 0 }, start = { x: 0, y: 0 }, cmd = '', i = 0;
  const num = () => Number(tok[i++]);
  while (i < tok.length) {
    if (/^[MLCZEmlcze]$/.test(tok[i])) cmd = tok[i++];
    const rel = cmd === cmd.toLowerCase();
    const at = (x: number, y: number) => (rel ? { x: cur.x + x, y: cur.y + y } : { x, y });
    const c = cmd.toUpperCase();
    if (c === 'E') break;
    // (a number after Z is not a command: it is passed over, not read as Z again for ever)
    if (c === 'Z') { cur = start; out.push({ ...cur }); cmd = ''; continue; }
    if (c === 'M' || c === 'L') {
      const x = num(), y = num();
      if (!Number.isFinite(x) || !Number.isFinite(y)) break;
      cur = at(x, y);
      if (c === 'M') start = cur;
      out.push({ ...cur });
      if (c === 'M') cmd = rel ? 'l' : 'L';
    } else if (c === 'C') {
      const p1 = at(num(), num()), p2 = at(num(), num()), p3 = at(num(), num());
      if (![p1, p2, p3].every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) break;
      const p0 = cur;
      for (let k = 1; k <= 16; k++) {
        const t = k / 16, u = 1 - t;
        out.push({
          x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
          y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
        });
      }
      cur = p3;
    } else i++;
  }
  if (!out.length) out.push({ x: 0, y: 0 });
  return out;
}

/** Where along its path something is, `p` of the way (by distance), as fractions of a slide of this size. */
export function pathAt(path: string, p: number, size: { w: number; h: number }): { x: number; y: number } {
  const pts = pathPoints(path);
  if (pts.length < 2) return pts[0];
  const d = [0];
  for (let k = 1; k < pts.length; k++) d.push(d[k - 1] + Math.hypot((pts[k].x - pts[k - 1].x) * size.w, (pts[k].y - pts[k - 1].y) * size.h));
  const want = Math.max(0, Math.min(1, p)) * d[d.length - 1];
  for (let k = 1; k < pts.length; k++) {
    if (d[k] < want && k < pts.length - 1) continue;
    const seg = d[k] - d[k - 1], t = seg > 0 ? (want - d[k - 1]) / seg : 1;
    return { x: pts[k - 1].x + (pts[k].x - pts[k - 1].x) * t, y: pts[k - 1].y + (pts[k].y - pts[k - 1].y) * t };
  }
  return pts[pts.length - 1];
}

/**
 * A path with every distance in it `k` times as long (its numbers are fractions of the slide; a path
 * drawn on a slide that shows `1 / k` times as much of the canvas as the slide it was made for goes the
 * same distance on the canvas). Its commands are kept.
 */
export function scalePath(path: string, k: number): string {
  if (!Number.isFinite(k) || k <= 0 || k === 1) return path;
  return path.replace(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g, (n) => f4(Number(n) * k));
}

/** A path `kx` times as far across and `ky` times as far down (its numbers come in pairs, across then down). */
export function stretchPath(path: string, kx: number, ky: number): string {
  if (!(kx > 0) || !(ky > 0) || !Number.isFinite(kx) || !Number.isFinite(ky) || (kx === 1 && ky === 1)) return path;
  let across = false;
  return path.replace(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g, (n) => { across = !across; return f4(Number(n) * (across ? kx : ky)); });
}

/** The same path run backwards, from where it ended (PowerPoint's Reverse Path Direction). */
export function reversePath(path: string): string {
  const pts = pathPoints(path);
  const end = pts[pts.length - 1];
  return `M 0 0 ${pts.slice(0, -1).reverse().map((p) => `L ${f4(p.x - end.x)} ${f4(p.y - end.y)}`).join(' ')} E`;
}

// ---------------------------------------------------------------- paragraphs

/** Each paragraph's text in a text box, for playing it a paragraph at a time (none for a turned text box, which plays whole). */
export function captionParas(doc: Doc, id: number): string[] | null {
  const c = doc.captions.get(id);
  return c && !c.rot ? plainText(c.runs).split('\n') : null;
}

/**
 * The animations with each one that plays text a paragraph at a time made into one for each
 * paragraph that has text (`paras` gives the paragraphs' text for a text box), each starting
 * as the first does: on its own click, with the one before, or after it. `groups` gives a text box's
 * paragraphs as the lines each has (more than one where it has line breaks): those play together.
 */
export function expandParas(anims: Anim[], paras: (captionId: number) => string[] | null, lineOf?: (captionId: number, para: number) => number, groups?: (captionId: number) => number[][] | null): Anim[] {
  if (!anims.some((a) => a.byPara || a.target.para !== undefined)) return anims;
  // (`lineOf` gives the place a paragraph has in the file being written, where lines of one paragraph
  // that follow a line break are one paragraph, PowerPoint's a:p: two paragraphs of one place play as one)
  const at = (id: number, k: number) => (lineOf ? lineOf(id, k) : k);
  // (each text box's paragraphs, looked up once)
  const known = new Map<number, string[] | null>();
  const textsOf = (id: number) => {
    if (!known.has(id)) known.set(id, paras(id));
    return known.get(id)!;
  };
  return anims.flatMap((a, i) => {
    if (a.target.kind !== 'caption') return [a];
    if (!a.byPara) {
      const { para, ...target } = a.target;
      if (para === undefined) return [a];
      // (text that isn't told apart into paragraphs, turned text say: the whole text box)
      const has = textsOf(a.target.id);
      if (!lineOf && !has) return [{ ...a, target }];
      // (a paragraph the text box doesn't have: nothing to move)
      if (has && para >= has.length) return [];
      if (!lineOf) return [a];
      // (the next line of the same paragraph, moving with the one before it: written with that one)
      const was = anims[i - 1];
      if (was && a.start === 'with' && !was.byPara && was.target.para !== undefined && was.target.para !== para && at(was.target.id, was.target.para) === at(target.id, para) &&
        JSON.stringify({ ...was, start: 0, target }) === JSON.stringify({ ...a, start: 0, target }) && targetKey(was.target) === targetKey(a.target)) return [];
      return [{ ...a, target: { ...target, para: at(target.id, para) } }];
    }
    const texts = textsOf(a.target.id);
    if (!texts) return [a];
    const full = [...new Set(texts.map((t, k) => (t.trim() ? at(a.target.id, k) : -1)).filter((k) => k >= 0))];
    if (!full.length) return [a];
    const together = groups?.(a.target.id);
    if (together?.some((g) => g.length > 1)) {
      const seen = new Set(full), each = together.map((g) => g.filter((k) => seen.has(k))).filter((g) => g.length);
      if (a.lastFirst) each.reverse();
      return each.flatMap((g, j) => g.map((k, l) => ({ ...a, target: { ...a.target, para: k }, byPara: undefined, lastFirst: undefined, ...(j && a.start !== 'with' ? { delay: 0 } : {}), ...(l ? { start: 'with' as const } : {}) })));
    }
    if (a.lastFirst) full.reverse();
    // (written to a file, each says it came from Reverse Order: the order can't, with one paragraph)
    return full.map((k, j) => ({ ...a, target: { ...a.target, para: k }, byPara: undefined, lastFirst: lineOf && a.lastFirst ? true : undefined, ...(j && a.start !== 'with' ? { delay: 0 } : {}) }));
  });
}

/** Which of `now`'s lines each of `was`'s lines is, after an edit; undefined for one that is gone. */
function linesAfter(was: string[], now: string[]): (number | undefined)[] {
  const out: (number | undefined)[] = new Array(was.length).fill(undefined);
  let a = 0, b = was.length, c = now.length;
  while (a < b && a < c && was[a] === now[a]) { out[a] = a; a++; }
  while (b > a && c > a && was[b - 1] === now[c - 1]) out[--b] = --c;
  // lines changed between two that weren't: the first of them with the first, and so on
  const pair = (i: number, i2: number, j: number, j2: number) => { for (let k = 0; i + k < i2 && j + k < j2; k++) out[i + k] = j + k; };
  const n = b - a, m = c - a;
  if (!n || !m || n * m > 1_000_000) { pair(a, b, a, c); return out; }
  // between them, the longest run of lines that are the same in both, in order
  const w = m + 1, len = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) len[i * w + j] = was[a + i] === now[a + j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
  let i = 0, j = 0, i0 = 0, j0 = 0;
  while (i < n && j < m) {
    if (was[a + i] === now[a + j]) { pair(a + i0, a + i, a + j0, a + j); out[a + i] = a + j; i0 = ++i; j0 = ++j; }
    else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++;
    else j++;
  }
  pair(a + i0, b, a + j0, c);
  return out;
}

/**
 * The animations of single paragraphs after an edit of their text boxes' text, each still on its own
 * paragraph, as in PowerPoint; one whose paragraph is gone goes too (and the next, if it played With
 * it, starts as it did). A paragraph typed into a text box whose every paragraph has its own animation
 * gets one like that of the paragraph before it. `textOf` gives a text box's paragraphs before and after,
 * or null when its text wasn't edited. The same list when nothing moved.
 */
export function followParas(anims: Anim[], textOf: (captionId: number) => { was: string[]; now: string[] } | null): Anim[] {
  const maps = new Map<number, (number | undefined)[] | null>();
  const out: Anim[] = [];
  let changed = false;
  let gone: Anim | null = null;
  for (const a of anims) {
    const { kind, id, para } = a.target;
    let next = a;
    if (kind === 'caption' && para !== undefined && !a.byPara) {
      if (!maps.has(id)) { const t = textOf(id); maps.set(id, t && linesAfter(t.was, t.now)); }
      const map = maps.get(id);
      const to = map ? map[para] : para;
      if (to === undefined) {
        changed = true;
        if (!gone || a.start !== 'with') gone = a;
        continue;
      }
      if (to !== para) { changed = true; next = { ...a, target: { ...a.target, para: to } }; }
      if (gone && a.start === 'with' && gone.start !== 'with' && gone.target.id === id) next = { ...next, start: gone.start };
    }
    gone = null;
    out.push(next);
  }
  for (const [id, map] of maps) {
    const t = map && textOf(id);
    if (t && animateNew(out, id, t, map)) changed = true;
  }
  return changed ? out : anims;
}

/**
 * Give each paragraph new in a text box an animation like that of the paragraph before it (of the one after, for a new
 * first paragraph), right after it, where every paragraph the text box had has just one of its own, all with the same
 * effect. `list` changed in place; true when one was added. `map`: which paragraph now each of those before is.
 */
function animateNew(list: Anim[], id: number, { was, now }: { was: string[]; now: string[] }, map: (number | undefined)[]): boolean {
  const shown = (texts: string[]) => texts.flatMap((x, k) => (x.trim() ? [k] : []));
  const kept = new Set(shown(was).map((k) => map[k])), before = [...kept].filter((k): k is number => k !== undefined);
  const mine = list.filter((a) => a.target.kind === 'caption' && a.target.id === id);
  // (one alone is no way of bringing the text in)
  if (shown(was).length < 2 || !before.length || mine.length !== before.length) return false;
  const of = new Map(mine.map((a) => [a.target.para, a])), kind = (a: Anim) => JSON.stringify([a.effect, !!a.exit, a.from ?? '', a.trigger ? targetKey(a.trigger) : '']);
  if (!before.every((k) => of.has(k)) || mine.some((a) => a.byPara || kind(a) !== kind(mine[0]))) return false;
  // (a text box played from its last paragraph to its first gets its new ones in that order too)
  const back = mine.length > 1 && mine.every((a, i) => !i || mine[i - 1].target.para! > a.target.para!);
  const ahead = (x: number, k: number) => (back ? x < k : x > k), lines = shown(now), all = new Set(mine);
  // (the paragraphs with animations in the order the lines are gone through, and the first of them not passed yet)
  const order = [...before].sort((x, y) => (back ? y - x : x - y));
  let added = false, prev: Anim | undefined, prevAt = -1, passed = 0;
  for (const k of back ? lines.reverse() : lines) {
    const own = of.get(k);
    if (own) { prev = own; prevAt = -1; continue; }
    if (kept.has(k)) continue;
    while (passed < order.length && !ahead(order[passed], k)) passed++;
    const next = passed < order.length ? of.get(order[passed]) : undefined;
    // (every paragraph ahead of this one is blank now: it goes by the nearest one behind it instead,
    // and comes in after it, as it would after a paragraph that still has text)
    const behind = passed ? of.get(order[passed - 1]) : undefined;
    const like = prev ?? next ?? behind, after = prev ?? (next ? undefined : behind);
    if (!like) continue;
    const a: Anim = { ...like, target: { ...like.target, para: k } };
    let at = like === prev && prevAt >= 0 ? prevAt : list.indexOf(like);
    if (after) {
      // (paragraphs that come in together stay together; what plays with or after the one before goes on doing so)
      if (next && next.start !== 'click') a.start = next.start;
      at++;
      if (a.start !== 'with') while (at < list.length && !all.has(list[at]) && (list[at].start === 'with' || (a.start === 'click' && list[at].start !== 'click'))) at++;
    } else {
      const rest = new Set(mine.filter((x) => x !== like).map((x) => x.start));
      if (rest.size === 1 && !rest.has('click')) {
        // (the one that was first now plays as the others do: known by its new entry from here on)
        const moved: Anim = { ...like, start: [...rest][0] };
        list[at] = moved;
        of.set(like.target.para, moved);
        all.add(moved);
      }
    }
    list.splice(at, 0, a);
    all.add(a);
    prev = a;
    prevAt = at;
    added = true;
  }
  return added;
}

// ---------------------------------------------------------------- what moves

/** One thing on a slide that moves as a whole (and is one shape or picture in PowerPoint). */
export interface Part {
  kind: 'text' | 'picture' | 'shape' | 'table' | 'connector' | 'drawing' | 'highlight';
  /** A highlight: its highlighted atoms and bonds (its structure is a part of its own). */
  sel: Selection;
  /** One paragraph of a text box (playing text a paragraph at a time). */
  para?: number;
}

const sel = (p: Partial<Selection>): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(), ...p });

/**
 * A slide's parts, back to front, as they are saved for PowerPoint. Each highlight on a structure
 * (each joined run of atoms and bonds of one colour and look) is a part too, just behind its
 * structure, so it can be animated on its own, as a shape can.
 */
export function slideParts(doc: Doc): Part[] {
  const p = splitSlide(doc);
  return [
    ...p.pictures.map((s): Part => ({ kind: 'picture', sel: sel({ shapes: new Set([s.id]) }) })),
    ...p.shapes.map((s): Part => ({ kind: 'shape', sel: sel({ shapes: new Set([s.id]) }) })),
    ...p.connectors.map((r): Part => ({ kind: 'connector', sel: sel({ arrows: new Set([r.id]) }) })),
    ...p.diagrams.map((g): Part => ({ kind: 'shape', sel: sel({ shapes: new Set([g.frame.id, ...g.shapes.map((x) => x.id)]), arrows: new Set(g.connectors.map((x) => x.id)) }) })),
    ...p.tables.map((s): Part => ({ kind: 'table', sel: sel({ shapes: new Set([s.id]) }) })),
    ...p.drawings.flatMap((s): Part[] => [...highlightParts(doc, s), { kind: 'drawing', sel: s }]),
    ...p.texts.map((c): Part => ({ kind: 'text', sel: sel({ captions: new Set([c.id]) }) })),
  ];
}

/** The highlights in part of a drawing: each run of highlighted atoms and bonds, joined by highlighted bonds, of one colour and look. */
export function highlightParts(doc: Doc, within: Selection): Part[] {
  const look = (x: { highlight?: string; hl?: object }) => (x.highlight ? x.highlight + JSON.stringify(x.hl ?? {}) : null);
  const parent = new Map<string, string>();
  const find = (k: string): string => { let r = k; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(k, r); return r; };
  const node = (k: string) => { if (!parent.has(k)) parent.set(k, k); return k; };
  const join = (a: string, b: string) => { parent.set(find(node(a)), find(node(b))); };
  for (const id of within.atoms) { const a = doc.atoms.get(id); if (a && look(a)) node(`a${id}`); }
  for (const id of within.bonds) {
    const b = doc.bonds.get(id);
    const k = b && look(b);
    if (!b || !k) continue;
    node(`b${id}`);
    // a bond joins its atoms when they have its look; else bonds of one look meet at the atom
    for (const end of [b.a1, b.a2]) {
      const a = doc.atoms.get(end);
      join(`b${id}`, a && look(a) === k ? `a${end}` : `e${end}|${k}`);
    }
  }
  const groups = new Map<string, Part>();
  for (const k of parent.keys()) {
    if (k[0] === 'e') continue;
    const r = find(k);
    let g = groups.get(r);
    if (!g) groups.set(r, (g = { kind: 'highlight', sel: sel({}) }));
    (k[0] === 'a' ? g.sel.atoms : g.sel.bonds).add(Number(k.slice(1)));
  }
  return [...groups.values()];
}

/** The highlights of a drawing with an atom or bond of the selection in them, or the bond `bond` (the one right-clicked). */
export function highlightsPicked(doc: Doc, picked: Pick<Selection, 'atoms' | 'bonds'>, bond: number | null = null): Part[] {
  const all = highlightParts(doc, sel({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()) }));
  const some = (ids: Set<number>, of: Set<number>) => { for (const id of ids) if (of.has(id)) return true; return false; };
  return all.filter((p) => (bond !== null && p.sel.bonds.has(bond)) || some(p.sel.atoms, picked.atoms) || some(p.sel.bonds, picked.bonds));
}

export function partHolds(part: Part, t: AnimTarget): boolean {
  const s = part.sel;
  // a keyframe move moves no object
  if (t.kind === 'keyframe') return false;
  if ((t.kind === 'highlight') !== (part.kind === 'highlight')) return false;
  if (part.para !== undefined) return t.kind === 'caption' && t.para === part.para && s.captions.has(t.id);
  if (t.kind === 'highlight') return t.bond ? s.bonds.has(t.id) : s.atoms.has(t.id);
  return t.kind === 'atom' ? s.atoms.has(t.id) : t.kind === 'caption' ? s.captions.has(t.id) : t.kind === 'shape' ? s.shapes.has(t.id) : s.arrows.has(t.id);
}

/** The part an animation moves (none when its object has been deleted). */
export function partOf(parts: Part[], t: AnimTarget): Part | undefined {
  if (parts.length <= FEW_PARTS) return parts.find((p) => partHolds(p, t));
  if (t.kind === 'keyframe') return undefined;
  let index = partIndex.get(parts);
  if (!index) partIndex.set(parts, (index = indexParts(parts)));
  const whole = index.get(holderKey(t));
  const own = t.kind === 'caption' && t.para !== undefined ? index.get(`${holderKey(t)}|${t.para}`) : undefined;
  const at = Math.min(whole ?? Infinity, own ?? Infinity);
  return at < Infinity ? parts[at] : undefined;
}

/** So few parts are gone through one by one. */
const FEW_PARTS = 16;
/** Which part holds each thing, for a slide in many (a text box of 1,000 paragraphs, each with its animation, asks for every one of them). */
const partIndex = new WeakMap<Part[], Map<string, number>>();
const holderKey = (t: AnimTarget): string => (t.kind === 'highlight' ? (t.bond ? 'hb' : 'ha') : t.kind) + t.id;
function indexParts(parts: Part[]): Map<string, number> {
  const out = new Map<string, number>();
  const add = (k: string, i: number) => { if (!out.has(k)) out.set(k, i); };
  parts.forEach((p, i) => {
    if (p.para !== undefined) { for (const id of p.sel.captions) add(`caption${id}|${p.para}`, i); return; }
    const hl = p.kind === 'highlight';
    for (const id of p.sel.atoms) add((hl ? 'ha' : 'atom') + id, i);
    if (hl) { for (const id of p.sel.bonds) add(`hb${id}`, i); return; }
    for (const id of p.sel.captions) add(`caption${id}`, i);
    for (const id of p.sel.shapes) add(`shape${id}`, i);
    for (const id of p.sel.arrows) add(`arrow${id}`, i);
  });
  return out;
}

/**
 * The parts with each text box played a paragraph at a time (an animation of one of its
 * paragraphs) split into one part for each of its paragraphs.
 */
export function splitParas(parts: Part[], anims: Anim[], paraCount: (captionId: number) => number): Part[] {
  const split = new Set(anims.filter((a) => a.target.kind === 'caption' && a.target.para !== undefined).map((a) => a.target.id));
  if (!split.size) return parts;
  return parts.flatMap((p) => {
    if (p.kind !== 'text' || p.para !== undefined) return [p];
    const id = minOf(p.sel.captions);
    if (!split.has(id)) return [p];
    return Array.from({ length: Math.max(1, paraCount(id)) }, (_, k): Part => ({ kind: 'text', sel: p.sel, para: k }));
  });
}

/**
 * An effect on a whole text box that is also played a paragraph at a time (another of its
 * animations is by paragraph): the box is in one part for each paragraph then, so the effect is
 * put on each of them, all at once (the first as it was, the rest With it, after the same delay).
 */
export function wholeOnParas(anims: Anim[], parts: Part[]): Anim[] {
  const split = new Set(parts.filter((p) => p.para !== undefined && p.kind === 'text').map((p) => minOf(p.sel.captions)));
  if (!split.size) return anims;
  return anims.flatMap((a) => {
    if (a.target.kind !== 'caption' || a.target.para !== undefined || !split.has(a.target.id)) return [a];
    const mine = parts.filter((p) => p.para !== undefined && p.sel.captions.has(a.target.id));
    if (!mine.length || parts.some((p) => p.para === undefined && partHolds(p, a.target))) return [a];
    return mine.map((p, k) => ({ ...a, target: { ...a.target, para: p.para }, wholeBox: true, ...(k ? { start: 'with' as const } : {}) }));
  });
}

/** The same for the animations of one text box's paragraphs with the same effect, set off the same way. */
export const paraKey = (a: Anim): string => JSON.stringify([targetKey(a.target), a.effect, !!a.exit, a.trigger ? targetKey(a.trigger) : '']);

/**
 * Animations with those of single paragraphs taken as ones of their whole text box: the first of each
 * effect for each box, the ones after it (its other paragraphs) left out.
 */
export function wholeOfParas(anims: Anim[]): Anim[] {
  const seen = new Set<string>();
  return anims.flatMap((a) => {
    if (a.target.para === undefined) return [a];
    const key = paraKey(a);
    if (seen.has(key)) return [];
    seen.add(key);
    const { para: _p, ...target } = a.target;
    void _p;
    return [{ ...a, target }];
  });
}

/** The structure a highlight is on. */
export function hostOf(parts: Part[], h: Part): Part | undefined {
  return parts.find((p) => p.kind === 'drawing' && ([...h.sel.bonds].some((id) => p.sel.bonds.has(id)) || [...h.sel.atoms].some((id) => p.sel.atoms.has(id))));
}

/**
 * The animations of structures after an edit that took away the atom one was known by (targetOf), each still on what
 * is left of its structure, or left it over on its own (`now.cut`), and those of highlights; `now` gives the atom to know it by instead (Doc.lastAtomsGone), and
 * `beside` an atom of a structure close enough to a box to be one object with what was in it (structureBeside). The same list when nothing changed.
 */
export function followAtoms(anims: Anim[], now: AtomsGone, beside: (box: Rect) => AnimTarget | undefined): Anim[] {
  if (!now.atoms.size && !now.lit.size && !now.alone.size && !now.cut.size) return anims;
  const besides = new Map<Rect, AnimTarget | undefined>();
  const moved = (t: AnimTarget): AnimTarget => {
    if (t.kind === 'highlight') {
      const to = now.lit.get(`${t.bond ? 'b' : 'a'}${t.id}`);
      if (!to) return t;
      const { bond: _b, ...rest } = t;
      void _b;
      return { ...rest, ...to };
    }
    if (t.kind !== 'atom') return t;
    // (the atom is still there, but on its own now: the animation stays on the rest of the structure)
    const id = now.atoms.get(t.id) ?? now.cut.get(t.id);
    const box = now.alone.get(t.id);
    // (nothing left of what it was bonded to, such as an ion of a salt: what else was in its object,
    // which can be an arrow or the text of a scheme as well as another structure)
    if (id === undefined && box) { if (!besides.has(box)) besides.set(box, beside(box)); return besides.get(box) ?? t; }
    return id === undefined ? t : { ...t, id };
  };
  let changed = false;
  const out = anims.map((a) => {
    const to = moved(a.target);
    // (a 3-D turn is a structure's own: it says nothing about an arrow or a label, and stays where it was)
    const target = a.effect === 'turn3d' && a.target.kind === 'atom' && to.kind !== 'atom' ? a.target : to;
    const trigger = a.trigger && moved(a.trigger);
    if (target === a.target && trigger === a.trigger) return a;
    changed = true;
    return { ...a, target, ...(trigger ? { trigger } : {}) };
  });
  return changed ? out : anims;
}

/**
 * Where a structure erased whole leaves its animations, by the box its atoms were in: a structure
 * near enough to have been one object with it (structureBeside), else the nearest scheme or plain
 * label it was drawn with, such as a scheme's arrow or its heading, as near as splitSlide groups
 * them. A picture, a table, a design shape, a placeholder, a text box, a link, a ChemDraw object
 * and an Auto-Animate piece are objects of their own, and are left alone.
 *
 * Reads the slide's parts once: the answer for each box comes from the same list.
 */
export function besideTargets(doc: Doc): (box: Rect) => AnimTarget | undefined {
  let near: { target: AnimTarget; box: Rect }[] | undefined;
  return (box) => {
    const id = structureBeside(doc, box);
    if (id !== undefined) return { kind: 'atom', id };
    const { gap: far, pad } = reachBeside(doc);
    near ??= slideParts(doc).filter(ourOwn(doc)).flatMap((part) => {
      const r = partBox(doc, part.sel);
      return r ? [{ target: targetOf(part), box: r }] : [];
    });
    const was = { x1: box.x1 - pad, y1: box.y1 - pad, x2: box.x2 + pad, y2: box.y2 + pad };
    let best: { target: AnimTarget; gap: number } | undefined;
    for (const { target, box: r } of near) {
      const away = Math.max(0, was.x1 - r.x2, r.x1 - was.x2) + Math.max(0, was.y1 - r.y2, r.y1 - was.y2);
      if (away <= far && (!best || away < best.gap)) best = { target, gap: away };
    }
    return best?.target;
  };
}

/** The parts a structure erased from beside them could have been drawn with: schemes and plain labels of the slide's own. */
const ourOwn = (doc: Doc) => (part: Part): boolean => {
  if (part.kind !== 'drawing' && part.kind !== 'text') return false;
  const piece = (x: { piece?: number; ole?: { id: number } } | undefined) => !x || x.piece !== undefined || !!x.ole;
  if ([...part.sel.atoms].some((id) => piece(doc.atoms.get(id)))) return false;
  if ([...part.sel.arrows].some((id) => piece(doc.arrows.get(id)))) return false;
  if ([...part.sel.shapes].some((id) => piece(doc.shapes.get(id)))) return false;
  return ![...part.sel.captions].some((id) => {
    const c = doc.captions.get(id);
    return !c || piece(c) || !!c.ph || c.wrap !== undefined || !!c.hidden || c.runs.some((r) => r.link);
  });
};

/** The target that names a part: a structure by its first atom, else its text, shape or arrow. */
export function targetOf(part: Part): AnimTarget {
  const first = (s: Set<number>) => Math.min(...s);
  const s = part.sel;
  if (part.kind === 'highlight') return s.atoms.size ? { kind: 'highlight', id: first(s.atoms) } : { kind: 'highlight', id: first(s.bonds), bond: true };
  if (s.atoms.size) return { kind: 'atom', id: first(s.atoms) };
  if (s.captions.size && part.kind === 'text') return { kind: 'caption', id: first(s.captions) };
  if (s.shapes.size) return { kind: 'shape', id: first(s.shapes) };
  if (s.arrows.size) return { kind: 'arrow', id: first(s.arrows) };
  return { kind: 'caption', id: first(s.captions) };
}

/** The part's name in the Animation pane: "Title: Route to taxol", "Structure", "Picture"… */
export function partName(doc: Doc, part: Part | undefined, para?: number): string {
  if (!part) return '(deleted)';
  const s = part.sel;
  switch (part.kind) {
    case 'text': {
      const c = doc.captions.get(Math.min(...s.captions));
      const text = c ? plainText(c.runs) : '';
      const words = (para === undefined ? text : text.split('\n')[para] ?? '').replace(/\s+/g, ' ').trim();
      const what = c?.ph === 'title' ? 'Title' : c?.ph === 'subtitle' ? 'Subtitle' : c?.ph ? 'Text' : 'Text box';
      return words ? `${what}: ${words.length > 28 ? words.slice(0, 27) + '…' : words}` : what;
    }
    case 'picture': return 'Picture';
    case 'table': return 'Table';
    case 'connector': return 'Connector';
    case 'shape': {
      const sh = doc.shapes.get(Math.min(...s.shapes));
      const words = sh?.text ? plainText(sh.text.runs).trim() : '';
      return words ? `Shape: ${words.length > 24 ? words.slice(0, 23) + '…' : words}` : 'Shape';
    }
    case 'highlight': {
      const x = s.atoms.size ? doc.atoms.get(Math.min(...s.atoms)) : doc.bonds.get(Math.min(...s.bonds));
      return `Highlight${x?.highlight ? ` (${colourName(x.highlight)})` : ''}`;
    }
    case 'drawing': return s.arrows.size ? 'Scheme' : s.atoms.size > 0 && countFragments(doc, s) > 1 ? 'Structures' : s.atoms.size ? 'Structure' : 'Drawing';
  }
}

/** A colour as a word when it is near one, else as written (#9ED9A8). */
function colourName(hex: string): string {
  const v = parseInt(hex.replace('#', ''), 16);
  const r = (v >> 16) & 255, g = (v >> 8) & 255, b = v & 255;
  const names: [string, number, number, number][] = [['yellow', 255, 230, 128], ['green', 158, 217, 168], ['blue', 169, 200, 255], ['pink', 242, 167, 195], ['orange', 246, 179, 138], ['teal', 26, 163, 163], ['red', 230, 80, 80], ['purple', 180, 140, 220], ['gray', 190, 190, 190]];
  let best = '', d = Infinity;
  for (const [n, R, G, B] of names) { const e = (r - R) ** 2 + (g - G) ** 2 + (b - B) ** 2; if (e < d) { d = e; best = n; } }
  return d < 2500 ? best : hex.toUpperCase();
}

function countFragments(doc: Doc, s: Selection): number {
  let n = 0;
  for (const f of doc.fragments()) if ([...f].some((id) => s.atoms.has(id))) n++;
  return n;
}

// ---------------------------------------------------------------- timing

/** An animation placed in time within its click: when it starts and ends, in seconds from the click. */
export interface Timed { anim: Anim; index: number; start: number; end: number; group: number }

/**
 * The clicks of a slide's animations, in order: each click starts the animations up to the next
 * one that waits for a click. When the first animation doesn't wait for a click, the first group
 * plays by itself as the slide comes in (`auto`).
 */
export interface Step { items: Timed[]; length: number; auto: boolean }

/** The animations that play in the slide's own order (not set off by a trigger). */
export const mainAnims = (anims: Anim[]): Anim[] => anims.filter((a) => !a.trigger);

/** The slide's triggered animations, by what sets them off, each in its order. */
export function triggerSeqs(anims: Anim[]): Map<string, { trigger: AnimTarget; anims: Anim[] }> {
  const out = new Map<string, { trigger: AnimTarget; anims: Anim[] }>();
  for (const a of anims) {
    if (!a.trigger) continue;
    const k = targetKey(a.trigger);
    const g = out.get(k) ?? { trigger: a.trigger, anims: [] };
    g.anims.push(a);
    out.set(k, g);
  }
  return out;
}

export function buildSteps(anims: Anim[]): Step[] {
  const steps: Step[] = [];
  let cur: Step | null = null;
  let groupStart = 0, maxEnd = 0, group = 0;
  anims.forEach((anim, index) => {
    if (!cur || anim.start === 'click') {
      cur = { items: [], length: 0, auto: !cur && anim.start !== 'click' };
      steps.push(cur);
      groupStart = 0; maxEnd = 0; group = 0;
    }
    let start: number;
    if (!cur.items.length) start = anim.delay;
    else if (anim.start === 'with') start = groupStart + anim.delay;
    else if (anim.start === 'after') { groupStart = maxEnd; group++; start = groupStart + anim.delay; }
    else start = anim.delay;
    const dur = anim.effect === 'appear' ? 0 : Math.max(0, anim.dur);
    const end = start + dur;
    cur.items.push({ anim, index, start, end, group });
    maxEnd = Math.max(maxEnd, end);
    cur.length = Math.max(cur.length, end);
  });
  return steps;
}

/**
 * How far along each animated part is, after `done` whole clicks and `t` seconds into the next
 * (t < 0: the next click hasn't happened). For each part: visible or not, and, while an effect
 * is running, which one and how far through (0 to 1).
 */
export interface PartState { visible: boolean; running?: { anim: Anim; p: number }; emph?: Emph }

/**
 * What emphasis effects have done to a part so far: its size (a multiple), its turn in degrees,
 * how solid it is (0 to 1), and a colour it is changing to (`mix` of the way; `was` the colour it
 * had changed to before, if any).
 */
export interface Emph {
  scale: number; rot: number; alpha: number; color?: string; mix: number; was?: string; dx?: number; dy?: number; view?: number[];
  /** What effects on the whole text box (wholeBox) have done to a paragraph: grown and turned about the whole box's middle, over its own `scale` and `rot`, which are about its own. */
  whole?: { scale: number; rot: number };
}

export const NO_EMPH: Emph = { scale: 1, rot: 0, alpha: 1, mix: 0 };

/** How far a part has moved along its motion paths, in points (on a slide of this size). */
export const moved = (e: Emph | undefined, size: { w: number; h: number }): { x: number; y: number } => ({ x: (e?.dx ?? 0) * size.w, y: (e?.dy ?? 0) * size.h });

/** Emphasis grown `k` times and turned `rot` degrees more by `a`: with the whole text box when `a` is on the whole box (wholeBox), else on its own. */
function grown(e: Emph, a: Anim, k: number, rot: number): Emph {
  if (!a.wholeBox) return { ...e, scale: e.scale * k, rot: e.rot + rot };
  return { ...e, whole: { scale: (e.whole?.scale ?? 1) * k, rot: (e.whole?.rot ?? 0) + rot } };
}

/** An emphasis effect `p` of the way through (1: finished, as it stays), from what came before. */
export function emphAt(held: Emph, a: Anim, p: number, size: { w: number; h: number } = { w: 960, h: 540 }): Emph {
  switch (a.effect) {
    case 'path': {
      const at = pathAt(a.path ?? 'M 0 0 E', p, size);
      return { ...held, dx: (held.dx ?? 0) + at.x, dy: (held.dy ?? 0) + at.y };
    }
    case 'pulse': return p >= 1 ? held : grown(held, a, 1 + 0.1 * Math.sin(Math.PI * p), 0);
    case 'grow': return grown(held, a, 1 + ((a.scale ?? EMPH_DEFAULTS.scale) - 1) * p, 0);
    case 'spin': return grown(held, a, 1, (a.turn ?? EMPH_DEFAULTS.turn) * p);
    case 'turn3d': {
      // eased in and out, the shortest way round from the view it was left in
      const e = p <= 0 ? 0 : p >= 1 ? 1 : p * p * (3 - 2 * p);
      return { ...held, view: viewBetween(held.view ?? SAME_VIEW, a.view ?? SAME_VIEW, e) };
    }
    case 'transparency': return { ...held, alpha: held.alpha + (1 - (a.opacity ?? EMPH_DEFAULTS.opacity) - held.alpha) * p };
    case 'colour': {
      const was = held.mix >= 1 ? held.color : held.was;
      return { ...held, color: a.color ?? EMPH_DEFAULTS.color, mix: p, ...(was ? { was } : {}) };
    }
    default: return held;
  }
}

/**
 * `fired`: how far each triggered sequence has played (by its trigger's key): whole clicks done,
 * and seconds into the next (t < 0: not started). `size` is the slide's, for motion paths.
 */
export function partStates(parts: Part[], anims: Anim[], done: number, t: number, fired?: Map<string, { done: number; t: number }>, size?: { w: number; h: number }): Map<Part, PartState> {
  const main = mainAnims(anims);
  const steps = buildSteps(main);
  const out = new Map<Part, PartState>();
  // before anything plays, parts that first come in are hidden (emphasis and paths leave them showing)
  const firstOf = new Map<Part, Anim>();
  for (const a of [...main, ...anims.filter((x) => x.trigger)]) {
    if (keepsShowing(a.effect)) continue;
    const p = partOf(parts, a.target);
    if (p && !firstOf.has(p)) firstOf.set(p, a);
  }
  for (const [p, a] of firstOf) out.set(p, { visible: !!a.exit });
  const emph = new Map<Part, Emph>();
  const apply = (it: Timed, at: number) => {
    const p = partOf(parts, it.anim.target);
    if (!p || at < it.start) return;
    if (keepsShowing(it.anim.effect)) {
      const held = emph.get(p) ?? NO_EMPH;
      const prog = at >= it.end ? 1 : Math.max(0, Math.min(1, (at - it.start) / Math.max(1e-6, it.end - it.start)));
      emph.set(p, emphAt(held, it.anim, prog, size));
      return;
    }
    if (at >= it.end && !(it.end === it.start && at === it.start && it.anim.effect !== 'appear')) {
      out.set(p, { visible: !it.anim.exit });
    } else {
      const span = Math.max(1e-6, it.end - it.start);
      out.set(p, { visible: true, running: { anim: it.anim, p: Math.max(0, Math.min(1, (at - it.start) / span)) } });
    }
  };
  // (a click's effects in the order they start, while it plays and once it has played alike: one
  // set with a delay is over one With it that starts at once, before the click ends and after)
  const byStart = (st: Step) => [...st.items].sort((a, b) => a.start - b.start);
  const play = (list: Step[], n: number, tt: number) => list.forEach((st, k) => {
    if (k < n) for (const it of byStart(st)) apply(it, Infinity);
    else if (k === n && tt >= 0) for (const it of byStart(st)) apply(it, tt);
  });
  play(steps, done, t);
  if (fired?.size) {
    for (const [key, g] of triggerSeqs(anims)) {
      const f = fired.get(key);
      if (f) play(buildSteps(g.anims.map((a, k) => (k ? a : { ...a, start: 'click' }))), f.done, f.t);
    }
  }
  for (const [p, e] of emph) out.set(p, { ...(out.get(p) ?? { visible: true }), emph: e });
  return out;
}

/** Number of clicks the slide's animations need (an automatic first group needs none). */
export function clickCount(anims: Anim[]): number {
  return buildSteps(mainAnims(anims)).filter((s) => !s.auto).length;
}

// ---------------------------------------------------------------- PowerPoint: transitions

const P_DIR: Record<Dir, string> = { left: 'l', right: 'r', up: 'u', down: 'd' };
const DIR_P: Record<string, Dir> = { l: 'left', r: 'right', u: 'up', d: 'down' };
const NS_MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
const NS_P14 = 'http://schemas.microsoft.com/office/powerpoint/2010/main';
const NS_P159 = 'http://schemas.microsoft.com/office/powerpoint/2015/09/main';

/** A slide's transition as PowerPoint writes it: its own duration for PowerPoint 2010 and later, a named speed for older ones. */
export function transitionXml(t: Transition | undefined): string {
  if (!t || (t.kind === 'none' && t.advanceAfter === undefined)) return '';
  const spd = t.dur <= 0.5 ? 'fast' : t.dur <= 0.75 ? 'med' : 'slow';
  const adv = t.advanceAfter !== undefined ? ` advTm="${Math.round(t.advanceAfter * 1000)}"` : '';
  if (t.kind === 'morph') {
    // PowerPoint 2019 and 365 morph; older ones fade
    return `<mc:AlternateContent xmlns:mc="${NS_MC}"><mc:Choice xmlns:p159="${NS_P159}" xmlns:p14="${NS_P14}" Requires="p159">` +
      `<p:transition spd="${spd}" p14:dur="${Math.round(t.dur * 1000)}"${adv}><p159:morph option="byObject"/></p:transition></mc:Choice>` +
      `<mc:Fallback><p:transition spd="${spd}"${adv}><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>`;
  }
  const body = t.kind === 'none' ? '' : t.kind === 'fade' ? '<p:fade/>' : `<p:${t.kind} dir="${P_DIR[t.dir ?? 'left']}"/>`;
  return `<mc:AlternateContent xmlns:mc="${NS_MC}"><mc:Choice xmlns:p14="${NS_P14}" Requires="p14">` +
    `<p:transition spd="${spd}" p14:dur="${Math.round(t.dur * 1000)}"${adv}>${body}</p:transition></mc:Choice>` +
    `<mc:Fallback><p:transition spd="${spd}"${adv}>${body}</p:transition></mc:Fallback></mc:AlternateContent>`;
}

/** A slide's transition from a PowerPoint file (other kinds of transition come in as Fade). */
export function readTransition(sld: Element, warn: (s: string) => void): Transition | undefined {
  const all = Array.from(sld.getElementsByTagNameNS('http://schemas.openxmlformats.org/presentationml/2006/main', 'transition'));
  const el = all[0];
  if (!el) return undefined;
  const ms = el.getAttributeNS(NS_P14, 'dur') ?? el.getAttribute('p14:dur');
  const spd = el.getAttribute('spd') ?? 'fast';
  const dur = ms ? Number(ms) / 1000 : spd === 'slow' ? 1 : spd === 'med' ? 0.75 : 0.5;
  const adv = el.getAttribute('advTm');
  const kid = Array.from(el.children).find((k) => k.localName !== 'sndAc' && k.localName !== 'extLst');
  let kind: TransitionKind = 'none';
  let dir: Dir | undefined;
  if (kid) {
    if (kid.localName === 'fade') kind = 'fade';
    else if (kid.localName === 'morph') kind = 'morph';
    else if (kid.localName === 'push' || kid.localName === 'wipe' || kid.localName === 'cover') {
      kind = kid.localName;
      dir = DIR_P[kid.getAttribute('dir') ?? 'l'] ?? 'left';
    } else {
      kind = 'fade';
      warn('Slide transitions other than Fade, Push, Wipe, Cover and Morph were imported as Fade.');
    }
  }
  return { kind, ...(dir ? { dir } : {}), dur: +dur.toFixed(3), ...(adv && /^\s*\d+(\.\d*)?\s*$/.test(adv) ? { advanceAfter: Number(adv) / 1000 } : {}) };
}

// ---------------------------------------------------------------- PowerPoint: animations

// (Turn in 3-D goes to PowerPoint as a Spin of next to nothing, which keeps its place in the order; the view rides in a tag)
const PRESET: Record<Effect, number> = { appear: 1, fly: 2, fade: 10, wipe: 22, pulse: 26, grow: 6, spin: 8, transparency: 9, colour: 1, path: 0, camera: 0, turn3d: 8 };
/** Colour Change on text is PowerPoint's Font Color (on anything else, its Fill Color). */
const PRESET_FONT_COLOR = 3;
const SUBTYPE: Record<Side, number> = { top: 1, right: 2, bottom: 4, left: 8 };
const SUBTYPE_SIDE: Record<number, Side> = { 1: 'top', 2: 'right', 4: 'bottom', 8: 'left' };
/** Wipe's filter: it reveals moving away from the side it starts at. */
const WIPE_FILTER: Record<Side, string> = { bottom: 'wipe(up)', left: 'wipe(right)', right: 'wipe(left)', top: 'wipe(down)' };

/**
 * A slide's animations as PowerPoint's timing tree: a sequence of clicks, each holding groups that
 * start one after another, each holding effects that start together (with their own delays).
 * `spidsOf` gives the PowerPoint shapes each animation moves (a table can be three: its title,
 * the table and its footnotes); animations of objects that weren't saved are left out. `linesOf`
 * gives a text box's paragraphs as they are written (see LinesOf).
 */
export function timingXml(anims: Anim[], spidsOf: (a: Anim) => number[], media: MediaTiming[] = [], spidOfTarget: (t: AnimTarget) => number | undefined = () => undefined, linesOf?: LinesOf): string {
  // a trigger that wasn't saved (deleted) leaves its animations out
  const live = anims.filter((a) => spidsOf(a).length && (!a.trigger || spidOfTarget(a.trigger) !== undefined));
  if (!live.length && !media.length) return '';
  // text boxes with only some of their paragraphs animated: not built by paragraph (bldP build="p", ECMA-376
  // Part 1, 19.5.13, is of all of them), so they are in no build
  const partly = new Set<number>();
  for (const id of new Set(live.filter((a) => a.target.para !== undefined).map((a) => a.target.id))) {
    const mine = live.filter((a) => a.target.kind === 'caption' && a.target.id === id);
    const has = new Set(mine.map((a) => a.target.para));
    if (!has.has(undefined) && linesOf?.(id)?.some((l, p) => l.text && !has.has(p))) for (const a of mine) for (const s of spidsOf(a)) partly.add(s);
  }
  // (Reverse Order: ECMA-376 Part 1, 19.5.13 bldP, rev. It is said for a build, a text box and a group number (grpId): a text box with
  // animations of its paragraphs both ways has the reversed ones in a second build)
  const paraSpids = (last: boolean) => new Set(live.filter((a) => a.target.para !== undefined && !!a.lastFirst === last).flatMap((a) => spidsOf(a)));
  const forward = paraSpids(false), reversed = paraSpids(true);
  let id = 3;
  const ms = (s: number) => Math.max(0, Math.round(s * 1000));
  const steps = buildSteps(mainAnims(live));
  const target = (spid: number, para?: number) => `<p:tgtEl><p:spTgt spid="${spid}"${para === undefined ? '/>' : `><p:txEl><p:pRg st="${para}" end="${para}"/></p:txEl></p:spTgt>`}</p:tgtEl>`;
  // the animation being written: its paragraph, when it plays one
  let para: number | undefined;
  const visibility = (spid: number, val: 'visible' | 'hidden', at: number) =>
    `<p:set><p:cBhvr><p:cTn id="${id++}" dur="1" fill="hold"><p:stCondLst><p:cond delay="${at}"/></p:stCondLst></p:cTn>${target(spid, para)}` +
    `<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="${val}"/></p:to></p:set>`;
  const bhvr = (spid: number, d: number, attr?: string, extra = '') =>
    `<p:cBhvr${extra}><p:cTn id="${id++}" dur="${d}" fill="hold"/>${target(spid, para)}${attr ? `<p:attrNameLst><p:attrName>${attr}</p:attrName></p:attrNameLst>` : ''}</p:cBhvr>`;
  const emphasis = (a: Anim, spid: number): string => {
    const d = Math.max(1, ms(a.dur));
    switch (a.effect) {
      case 'pulse': return `<p:animScale><p:cBhvr><p:cTn id="${id++}" dur="${Math.max(1, Math.round(d / 2))}" autoRev="1" fill="hold"/>${target(spid, para)}</p:cBhvr><p:by x="110000" y="110000"/></p:animScale>`;
      case 'path': return `<p:animMotion origin="layout" path="${xmlChars(a.path ?? 'M 0 0 E').replace(/"/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}" pathEditMode="relative" ptsTypes="">` +
        `<p:cBhvr><p:cTn id="${id++}" dur="${d}" fill="hold"/>${target(spid, para)}<p:attrNameLst><p:attrName>ppt_x</p:attrName><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr></p:animMotion>`;
      case 'grow': {
        const k = Math.round((a.scale ?? EMPH_DEFAULTS.scale) * 100000);
        return `<p:animScale>${bhvr(spid, d)}<p:by x="${k}" y="${k}"/></p:animScale>`;
      }
      case 'spin': return `<p:animRot by="${Math.round((a.turn ?? EMPH_DEFAULTS.turn) * 60000)}">${bhvr(spid, d, 'r')}</p:animRot>`;
      case 'turn3d': return `<p:animRot by="1">${bhvr(spid, d, 'r')}</p:animRot>`;
      case 'transparency': {
        const v = +(1 - (a.opacity ?? EMPH_DEFAULTS.opacity)).toFixed(3);
        return `<p:set>${bhvr(spid, d, 'style.opacity')}<p:to><p:strVal val="${v}"/></p:to></p:set>` +
          `<p:animEffect filter="image" prLst="opacity: ${v}">${bhvr(spid, d, undefined, ' rctx="IE"')}</p:animEffect>`;
      }
      case 'colour': {
        // (a colour from a file that isn't six hex digits would break the slide's XML: the default is written)
        const given = (a.color ?? '').replace('#', '').toUpperCase();
        const c = /^[0-9A-F]{6}$/.test(given) ? given : EMPH_DEFAULTS.color.replace('#', '').toUpperCase();
        if (a.target.kind === 'caption') return `<p:animClr clrSpc="rgb" dir="cw">${bhvr(spid, d, 'style.color')}<p:to><a:srgbClr val="${c}"/></p:to></p:animClr>`;
        return `<p:animClr clrSpc="rgb" dir="cw">${bhvr(spid, d, 'fillcolor')}<p:to><a:srgbClr val="${c}"/></p:to></p:animClr>` +
          `<p:set>${bhvr(spid, d, 'fill.type')}<p:to><p:strVal val="solid"/></p:to></p:set>` +
          `<p:set>${bhvr(spid, d, 'fill.on')}<p:to><p:strVal val="true"/></p:to></p:set>`;
      }
      default: return '';
    }
  };
  const behaviours = (a: Anim, spid: number): string => {
    para = a.target.para;
    if (keepsShowing(a.effect)) return emphasis(a, spid);
    const d = ms(a.dur);
    const out = !!a.exit;
    const parts: string[] = [];
    if (!out) parts.push(visibility(spid, 'visible', 0));
    if (a.effect === 'fade' || a.effect === 'wipe') {
      const filter = a.effect === 'fade' ? 'fade' : WIPE_FILTER[a.from ?? 'bottom'];
      parts.push(`<p:animEffect transition="${out ? 'out' : 'in'}" filter="${filter}"><p:cBhvr><p:cTn id="${id++}" dur="${d}"/>${target(spid, para)}</p:cBhvr></p:animEffect>`);
    } else if (a.effect === 'fly') {
      const side = a.from ?? 'bottom';
      const away = side === 'left' ? ['0-#ppt_w/2', '#ppt_y'] : side === 'right' ? ['1+#ppt_w/2', '#ppt_y'] : side === 'top' ? ['#ppt_x', '0-#ppt_h/2'] : ['#ppt_x', '1+#ppt_h/2'];
      const home = ['#ppt_x', '#ppt_y'];
      const [from, to] = out ? [home, away] : [away, home];
      ['ppt_x', 'ppt_y'].forEach((attr, k) => {
        parts.push(`<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="${id++}" dur="${d}" fill="hold"/>${target(spid, para)}` +
          `<p:attrNameLst><p:attrName>${attr}</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst>` +
          `<p:tav tm="0"><p:val><p:strVal val="${from[k]}"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="${to[k]}"/></p:val></p:tav></p:tavLst></p:anim>`);
      });
    }
    if (out) parts.push(visibility(spid, 'hidden', a.effect === 'appear' ? 0 : Math.max(0, d - 1)));
    return parts.join('');
  };
  /** A sequence's clicks: each holding groups that start one after another (in a trigger's sequence the first starts at once). */
  const clicksXml = (list: Step[], interactive = false) => list.map((st, n) => {
    const groups = new Map<number, Timed[]>();
    for (const it of st.items) groups.set(it.group, [...(groups.get(it.group) ?? []), it]);
    const cond = st.auto ? `<p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>` : interactive && !n ? '<p:cond delay="0"/>' : '<p:cond delay="indefinite"/>';
    const inner = [...groups.values()].map((items) => {
      const g0 = Math.min(...items.map((it) => it.start - it.anim.delay));
      const effects = items.map((it, j) => {
        const a = it.anim;
        const first = j === 0 && it.group === 0 ? (st.auto ? (a.start === 'after' ? 'afterEffect' : 'withEffect') : 'clickEffect') : a.start === 'after' ? 'afterEffect' : a.start === 'with' ? 'withEffect' : 'clickEffect';
        const sub = (a.effect === 'wipe' || a.effect === 'fly') ? SUBTYPE[a.from ?? 'bottom'] : 0;
        // more shapes than one: the others move with the first
        const preset = a.effect === 'colour' && a.target.kind === 'caption' ? PRESET_FONT_COLOR : PRESET[a.effect];
        const cls = a.effect === 'path' ? 'path' : isEmphasis(a.effect) ? 'emph' : a.exit ? 'exit' : 'entr';
        return spidsOf(a).map((spid, k) => `<p:par><p:cTn id="${id++}" presetID="${preset}" presetClass="${cls}" presetSubtype="${sub}" fill="hold"${partly.has(spid) ? '' : ` grpId="${a.lastFirst && a.target.para !== undefined && forward.has(spid) ? 1 : 0}"`} nodeType="${k ? 'withEffect' : first}">` +
          `<p:stCondLst><p:cond delay="${ms(it.start - g0)}"/></p:stCondLst><p:childTnLst>${behaviours(a, spid)}</p:childTnLst></p:cTn></p:par>`).join('');
      }).join('');
      return `<p:par><p:cTn id="${id++}" fill="hold"><p:stCondLst><p:cond delay="${ms(g0)}"/></p:stCondLst><p:childTnLst>${effects}</p:childTnLst></p:cTn></p:par>`;
    }).join('');
    return `<p:par><p:cTn id="${id++}" fill="hold"><p:stCondLst>${cond}</p:stCondLst><p:childTnLst>${inner}</p:childTnLst></p:cTn></p:par>`;
  }).join('');
  const clicks = clicksXml(steps);
  // triggers: a sequence of their own each, set off by a click on the object
  const triggered = [...triggerSeqs(live).values()].map((g) => {
    const spid = spidOfTarget(g.trigger)!;
    const list = buildSteps(g.anims.map((a, k) => (k ? a : { ...a, start: 'click' as const })));
    return `<p:seq concurrent="1" nextAc="seek"><p:cTn id="${id++}" restart="whenNotActive" fill="hold" evtFilter="cancelBubble" nodeType="interactiveSeq">` +
      `<p:stCondLst><p:cond evt="onClick" delay="0">${target(spid)}</p:cond></p:stCondLst><p:endSync evt="end" delay="0"><p:rtn val="all"/></p:endSync>` +
      `<p:childTnLst>${clicksXml(list, true)}</p:childTnLst></p:cTn><p:nextCondLst><p:cond evt="onClick" delay="0">${target(spid)}</p:cond></p:nextCondLst></p:seq>`;
  }).join('');
  // videos and sounds that start by themselves: played as the slide comes in, before its animations
  const auto = media.filter((m) => m.media.start !== 'click');
  const call = (m: MediaTiming, k: number, node: string, cmd: string, preset: number) =>
    `<p:par><p:cTn id="${id++}" presetID="${preset}" presetClass="mediacall" presetSubtype="0" fill="hold" nodeType="${k ? 'withEffect' : node}"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>` +
    `<p:cmd type="call" cmd="${cmd}"><p:cBhvr><p:cTn id="${id++}" dur="1" fill="hold"/>${target(m.spid)}</p:cBhvr></p:cmd></p:childTnLst></p:cTn></p:par>`;
  let main = clicks;
  if (auto.length) {
    const group = `<p:par><p:cTn id="${id++}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>${auto.map((m, k) => call(m, k, 'afterEffect', 'playFrom(0.0)', 1)).join('')}</p:childTnLst></p:cTn></p:par>`;
    if (steps[0]?.auto) main = clicks.replace(/^(<p:par><p:cTn id="\d+" fill="hold"><p:stCondLst>.*?<\/p:stCondLst><p:childTnLst>)/, `$1${group}`);
    else main = `<p:par><p:cTn id="${id++}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond></p:stCondLst><p:childTnLst>${group}</p:childTnLst></p:cTn></p:par>` + clicks;
  }
  const mainSeq = main ? `<p:seq concurrent="1" nextAc="seek"><p:cTn id="${id++}" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${main}</p:childTnLst></p:cTn>` +
    `<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>` +
    `<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>` : '';
  // ones that start when clicked: a sequence of their own, set off by a click on them (play, or pause)
  const clicked = media.filter((m) => m.media.start === 'click').map((m) =>
    `<p:seq concurrent="1" nextAc="seek"><p:cTn id="${id++}" restart="whenNotActive" fill="hold" evtFilter="cancelBubble" nodeType="interactiveSeq">` +
    `<p:stCondLst><p:cond evt="onClick" delay="0">${target(m.spid)}</p:cond></p:stCondLst><p:endSync evt="end" delay="0"><p:rtn val="all"/></p:endSync><p:childTnLst>` +
    `<p:par><p:cTn id="${id++}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="${id++}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>` +
    `${call(m, 0, 'clickEffect', 'togglePause', 2)}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn>` +
    `<p:nextCondLst><p:cond evt="onNext" delay="0">${target(m.spid)}</p:cond></p:nextCondLst></p:seq>`).join('');
  // each one's own settings: volume, looping, across slides, hidden when stopped, full screen
  const nodes = media.map((m) => {
    const v = m.media;
    const vol = v.vol === undefined ? 80000 : Math.round(Math.max(0, Math.min(1, v.vol)) * 100000);
    const attrs = `vol="${vol}"${v.mute ? ' mute="1"' : ''}${v.audio && v.across ? ' numSld="999"' : ''}${v.audio && v.hide ? ' showWhenStopped="0"' : ''}`;
    const node = `<p:cMediaNode ${attrs}><p:cTn id="${id++}"${v.once ? '' : ' repeatCount="indefinite"'} fill="hold" display="0"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst></p:cTn>${target(m.spid)}</p:cMediaNode>`;
    return v.audio ? `<p:audio>${node}</p:audio>` : `<p:video${v.full ? ' fullScrn="1"' : ''}>${node}</p:video>`;
  }).join('');
  const spids = [...new Set(live.flatMap((a) => spidsOf(a)))].filter((s) => !partly.has(s));
  const byPara = new Set(live.filter((a) => a.target.para !== undefined).flatMap((a) => spidsOf(a)));
  const xml = `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>` +
    `${mainSeq}${triggered}${clicked}${nodes}</p:childTnLst></p:cTn></p:par></p:tnLst>${spids.length ? `<p:bldLst>${spids.map((s) => `<p:bldP spid="${s}" grpId="0"${byPara.has(s) ? ' build="p"' : ''}${reversed.has(s) && !forward.has(s) ? ' rev="1"' : ''}/>${reversed.has(s) && forward.has(s) ? `<p:bldP spid="${s}" grpId="1" build="p" rev="1"/>` : ''}`).join('')}</p:bldLst>` : ''}</p:timing>`;
  // number the timing nodes in the order they are written, as PowerPoint does
  let n = 0;
  return xml.replace(/<p:cTn id="\d+"/g, () => `<p:cTn id="${++n}"`);
}

/** The most animations effects on several paragraphs each are read as (one for each paragraph). */
const MAX_PARA_ANIMS = 20_000;

/**
 * A text box's paragraphs as a PowerPoint file has them (a:p), each with the places of its lines here
 * (more than one where it has line breaks: those with text, or the first when none has) and whether it has text.
 */
export type LinesOf = (captionId: number) => { at: number[]; text: boolean }[] | null;

/** An on/off setting that is on, as onOff in io/ooxml.ts reads one (which would bring the Office packages' readers into every slide show). */
const isOn = (v: string | null) => v === '1' || v === 'true' || v === 'on';

/**
 * A slide's animations from PowerPoint's timing tree. `targetOfSpid` gives the object made from
 * each PowerPoint shape. Effects other than Appear, Fade, Wipe, Fly, the emphasis effects and
 * motion paths come in as Fade. Text played a paragraph at a time comes in so (byPara) when every
 * paragraph starts as the first does; one with only some of its paragraphs animated, or with
 * paragraphs that start differently (By 1st Level Paragraphs: sub-bullets With their bullet), as an
 * animation for each paragraph. Sequences set off by a click on an object come in as triggers.
 *
 * `linesOf` gives a text box's paragraphs as the file has them (see LinesOf).
 */
export function readTiming(sld: Element, targetOfSpid: (spid: number) => AnimTarget | null, warn: (s: string) => void, linesOf?: LinesOf): Anim[] {
  const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
  const kidsOf = (el: Element | null | undefined, name: string) => el ? Array.from(el.children).filter((c) => c.localName === name) : [];
  const kid = (el: Element | null | undefined, ...path: string[]) => {
    let cur: Element | null | undefined = el;
    for (const p of path) cur = cur ? kidsOf(cur, p)[0] : undefined;
    return cur ?? null;
  };
  const timing = kidsOf(sld, 'timing')[0];
  if (!timing) return [];
  const seqs = Array.from(timing.getElementsByTagNameNS(P, 'cTn')).filter((c) => c.getAttribute('nodeType') === 'mainSeq' || c.getAttribute('nodeType') === 'interactiveSeq');
  if (!seqs.length) return [];
  const out: Anim[] = [];
  // (what the show will move, line by line: a small damaged file can give thousands of effects a paragraph of a thousand lines)
  const room = { left: MAX_PARA_ANIMS };
  const delayOf = (cTn: Element | null) => {
    const v = kid(cTn, 'stCondLst', 'cond')?.getAttribute('delay');
    return v && v !== 'indefinite' ? Number(v) / 1000 : 0;
  };
  // the paragraphs of each text box played one at a time, as PowerPoint lists them
  const builds = Array.from(timing.getElementsByTagNameNS(P, 'bldP')).filter((b) => b.getAttribute('build') === 'p');
  // (each effect names its own by the shape and grpId, 19.5.13: a box can have two animations, one of them in reverse)
  const buildKeys = (list: Element[]) => new Set(list.flatMap((b) => [`${Number(b.getAttribute('spid'))}`, `${Number(b.getAttribute('spid'))} ${b.getAttribute('grpId')}`]));
  const buildKey = (tn: Element, spid: number) => (tn.hasAttribute('grpId') ? `${spid} ${tn.getAttribute('grpId')}` : `${spid}`);
  const paraBuilt = buildKeys(builds);
  // (those built last to first, which one paragraph's order doesn't show)
  const paraReversed = buildKeys(builds.filter((b) => isOn(b.getAttribute('rev'))));
  for (const seq of seqs) {
    let trigger: AnimTarget | undefined;
    if (seq.getAttribute('nodeType') === 'interactiveSeq') {
      const spid = Number(kid(seq, 'stCondLst', 'cond')?.getElementsByTagNameNS(P, 'spTgt')[0]?.getAttribute('spid'));
      const t = Number.isFinite(spid) ? targetOfSpid(spid) : null;
      if (!t) continue;
      trigger = t;
    }
    const start = out.length;
    // (each text box's paragraphs, looked up once)
    const lines = new Map<number, ReturnType<LinesOf>>();
    const linesIn: LinesOf = (id) => {
      if (!lines.has(id)) lines.set(id, linesOf?.(id) ?? null);
      return lines.get(id)!;
    };
    // the animations of one paragraph (target.para, counted as the file does until foldParas)
    const ofPara = new Map<Anim, { built: boolean; reversed: boolean }>();
    const add = (a: Anim, paras: number[] | undefined, built: boolean, reversed: boolean) => {
      if (!paras) { out.push(a); return; }
      paras.forEach((para, k) => {
        const one: Anim = { ...a, target: { ...a.target, para }, ...(k ? { start: 'with' as const } : {}) };
        ofPara.set(one, { built, reversed });
        out.push(one);
      });
    };
    for (const click of kidsOf(kid(seq, 'childTnLst'), 'par')) {
      const clickTn = kid(click, 'cTn');
      for (const group of kidsOf(kid(clickTn, 'childTnLst'), 'par')) {
        const groupTn = kid(group, 'cTn');
        for (const eff of kidsOf(kid(groupTn, 'childTnLst'), 'par')) {
          const tn = kid(eff, 'cTn');
          if (!tn) continue;
          const cls = tn.getAttribute('presetClass');
          if (cls !== 'entr' && cls !== 'exit' && cls !== 'emph' && cls !== 'path') continue; // media calls and the like
          const spTgt = tn.getElementsByTagNameNS(P, 'spTgt')[0];
          const spid = Number(spTgt?.getAttribute('spid'));
          const target = Number.isFinite(spid) ? targetOfSpid(spid) : null;
          if (!target) continue;
          const pRg = spTgt?.getElementsByTagNameNS(P, 'pRg')[0];
          // the paragraphs it is of, first and last (CT_IndexRange, ECMA-376 Part 1, 19.5.68 pRg)
          const count = pRg && target.kind === 'caption' ? linesIn(target.id)?.length : undefined;
          const from = Number(pRg?.getAttribute('st') ?? NaN), to = Number(pRg?.getAttribute('end') ?? NaN);
          let paras: number[] | undefined;
          if (pRg && target.kind === 'caption' && Number.isInteger(from) && from >= 0) {
            // (a paragraph the text box doesn't have: nothing to animate)
            if (count !== undefined && from >= count) continue;
            const last = count !== undefined && Number.isInteger(to) ? Math.min(to, count - 1) : from;
            // (a damaged file can give every effect every paragraph: past any slide's worth, the whole text box)
            const n = Math.max(1, last - from + 1);
            if (n === 1 || out.length + n <= MAX_PARA_ANIMS) paras = Array.from({ length: n }, (_, k) => from + k);
          }
          const buildOf = buildKey(tn, spid), built = paraBuilt.has(buildOf), reversed = paraReversed.has(buildOf);
          if (spTgt && spTgt.children.length && !paras) warn('Animations of only some paragraphs of a text box now move the whole text box.');
          const preset = Number(tn.getAttribute('presetID'));
          const node = tn.getAttribute('nodeType');
          const startOf: Anim['start'] = node === 'withEffect' ? 'with' : node === 'afterEffect' ? 'after' : 'click';
          const prev = out.length > start ? out[out.length - 1] : undefined;
          // the same object moving in two PowerPoint shapes (a table and its title); two paragraphs are two things
          const sameThing = !!prev && startOf === 'with' && !paras && prev.target.para === undefined && prev.target.kind === target.kind && prev.target.id === target.id;
          const extra: Partial<Anim> = trigger ? { trigger: { ...trigger } } : {};
          if (cls === 'path') {
            const motion = tn.getElementsByTagNameNS(P, 'animMotion')[0];
            const durs = Array.from(tn.getElementsByTagNameNS(P, 'cTn')).map((c) => Number(c.getAttribute('dur'))).filter((d) => Number.isFinite(d) && d > 1);
            if (sameThing && prev.effect === 'path') continue;
            add({ target, effect: 'path', path: motion?.getAttribute('path') ?? 'M 0 0 E', pathKind: 'custom', start: startOf, dur: (durs[0] ?? 2000) / 1000, delay: delayOf(tn), ...extra }, paras, built, reversed);
            continue;
          }
          if (cls === 'emph') {
            const e = readEmphasis(tn, preset, warn);
            const durs = Array.from(tn.getElementsByTagNameNS(P, 'cTn')).map((c) => Number(c.getAttribute('dur')) * (isOn(c.getAttribute('autoRev')) ? 2 : 1)).filter((d) => Number.isFinite(d) && d > 1);
            if (sameThing && prev.effect === e.effect) continue;
            add({ target, ...e, start: startOf, dur: (durs[0] ?? 2000) / 1000, delay: delayOf(tn), ...extra }, paras, built, reversed);
            continue;
          }
          const effect: Effect = preset === 1 ? 'appear' : preset === 2 ? 'fly' : preset === 22 ? 'wipe' : preset === 10 ? 'fade' : 'fade';
          if (![1, 2, 10, 22].includes(preset)) warn('Animations other than Appear, Fade, Wipe and Fly were imported as Fade.');
          // how long: the first behaviour that takes time
          const durs = Array.from(tn.getElementsByTagNameNS(P, 'cTn')).map((c) => Number(c.getAttribute('dur'))).filter((d) => Number.isFinite(d) && d > 1);
          const sub = Number(tn.getAttribute('presetSubtype'));
          if (sameThing && prev.effect === effect && !!prev.exit === (cls === 'exit')) continue;
          add({
            target, effect, ...(cls === 'exit' ? { exit: true } : {}),
            ...(effect === 'wipe' || effect === 'fly' ? { from: SUBTYPE_SIDE[sub] ?? 'bottom' } : {}),
            start: startOf, dur: effect === 'appear' ? 0 : (durs[0] ?? 500) / 1000, delay: delayOf(tn), ...extra,
          }, paras, built, reversed);
        }
      }
    }
    if (ofPara.size) pushAll(out, foldParas(out.splice(start), ofPara, linesIn, room, warn));
  }
  return out;
}

/**
 * The animations of one sequence with those of single paragraphs (`ofPara`) put together: a run of
 * them that takes in every paragraph of the text box once, all alike and starting as expandParas
 * would start them, is one animation by paragraph. Any other run stays an animation for each
 * paragraph, on the lines the paragraph has here. `room`: how many lines may still be moved one by
 * one; past it a run moves the whole text box.
 */
function foldParas(anims: Anim[], ofPara: Map<Anim, { built: boolean; reversed: boolean }>, linesOf: LinesOf, room: { left: number }, warn: (s: string) => void): Anim[] {
  const alike = (a: Anim) => JSON.stringify([a.target.id, { ...a, target: 0, start: 0, delay: 0 }]);
  const out: Anim[] = [];
  for (let i = 0; i < anims.length;) {
    const first = anims[i];
    const info = ofPara.get(first);
    if (!info) { out.push(first); i++; continue; }
    // the run: the same effect on paragraphs not in it yet (one met again starts a new run)
    const run = [first], seen = new Set([first.target.para!]), key = alike(first);
    for (let a = anims[i + 1]; a && ofPara.has(a) && !seen.has(a.target.para!) && alike(a) === key; a = anims[i + run.length]) { run.push(a); seen.add(a.target.para!); }
    i += run.length;
    const lines = linesOf(first.target.id);
    const all = !lines || (lines.every((l, p) => seen.has(p) === l.text));
    const { para: _p, ...target } = first.target;
    void _p;
    // (a text box not built by paragraph, all its paragraphs at once: the text box as one object)
    if (all && !info.built && run.every((a, k) => !k || (a.start === 'with' && a.delay === first.delay))) { out.push({ ...first, target }); continue; }
    const moves = run.reduce((n, a) => n + (lines?.[a.target.para!]?.at.length ?? 1), 0);
    if (moves > room.left) {
      warn('Animations of only some paragraphs of a text box now move the whole text box.');
      out.push({ ...first, target });
      continue;
    }
    room.left -= moves;
    // (listed first to last, or last to first: PowerPoint's Reverse Order. A paragraph with line breaks comes in whole, so
    // in reverse, where its lines would each come in before the one above, it stays one for each paragraph)
    const up = run.every((a, k) => !k || a.target.para! > run[k - 1].target.para!);
    const down = !up && run.every((a, k) => !k || a.target.para! < run[k - 1].target.para!) && !lines?.some((l) => l.text && l.at.length > 1);
    if (all && (up || down) && run.every((a, k) => !k || (a.start === first.start && a.delay === (first.start === 'with' ? first.delay : 0)))) {
      out.push({ ...first, target, byPara: true, ...(down || (run.length === 1 && info.reversed) ? { lastFirst: true } : {}) });
      continue;
    }
    for (const a of run) {
      (lines?.[a.target.para!]?.at ?? [a.target.para!]).forEach((para, k) => out.push({ ...a, target: { ...target, para }, ...(k ? { start: 'with' as const } : {}) }));
    }
  }
  return out;
}

/**
 * An emphasis effect from PowerPoint: Pulse, Grow/Shrink, Spin and Transparency as they are,
 * any change of colour (fill, text or line) as Colour Change, and the others as Pulse.
 */
function readEmphasis(tn: Element, preset: number, warn: (s: string) => void): Pick<Anim, 'effect' | 'scale' | 'turn' | 'opacity' | 'color'> {
  const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
  const first = (name: string) => tn.getElementsByTagNameNS(P, name)[0];
  const clr = first('animClr');
  if (clr || [1, 3, 7, 19].includes(preset)) {
    const rgb = clr?.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/main', 'srgbClr')[0]?.getAttribute('val');
    return { effect: 'colour', color: rgb && /^[0-9a-f]{6}$/i.test(rgb) ? `#${rgb.toLowerCase()}` : EMPH_DEFAULTS.color };
  }
  if (preset === 8 || (first('animRot') && preset !== 26)) {
    const by = Number(first('animRot')?.getAttribute('by'));
    return { effect: 'spin', turn: Number.isFinite(by) && by ? +(by / 60000).toFixed(2) : EMPH_DEFAULTS.turn };
  }
  if (preset === 9) {
    const sets = Array.from(tn.getElementsByTagNameNS(P, 'set')).find((x) => x.textContent?.includes('style.opacity') || /opacity/.test(x.getElementsByTagNameNS(P, 'attrName')[0]?.textContent ?? ''));
    const v = Number(sets?.getElementsByTagNameNS(P, 'strVal')[0]?.getAttribute('val'));
    return { effect: 'transparency', opacity: Number.isFinite(v) ? +(1 - v).toFixed(3) : EMPH_DEFAULTS.opacity };
  }
  if (preset === 6) {
    const by = first('by');
    // (thousandths of a percent, or "150%" as Strict files write them, [MS-OI29500] 2.1.1239)
    const x = dmlFraction(by?.getAttribute('x'), NaN), y = dmlFraction(by?.getAttribute('y'), NaN);
    const k = Number.isFinite(x) && x ? (Number.isFinite(y) && y ? (x + y) / 2 : x) : NaN;
    // (within 1% and 100 times: a damaged size neither hides the object nor overflows when saved)
    const scale = Number.isFinite(k) ? +Math.min(100, Math.max(0.01, k)).toFixed(3) : NaN;
    return { effect: 'grow', scale: Number.isFinite(scale) && k > 0 ? scale : EMPH_DEFAULTS.scale };
  }
  if (preset !== 26) warn('Emphasis effects other than Pulse, Grow/Shrink, Spin, Transparency and color changes were imported as Pulse.');
  return { effect: 'pulse' };
}

/**
 * How each video and sound on a slide plays, from PowerPoint's timing tree, by PowerPoint shape:
 * when it starts (by itself, or when clicked: one started by a click of the show counts as
 * clicked), its volume, looping, across slides, hidden when stopped and full screen.
 */
export function readMediaTiming(sld: Element): Map<number, Partial<Media>> {
  const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
  const out = new Map<number, Partial<Media>>();
  const timing = Array.from(sld.children).find((c) => c.localName === 'timing');
  if (!timing) return out;
  const spidIn = (el: Element | null | undefined) => Number(el?.getElementsByTagNameNS(P, 'spTgt')[0]?.getAttribute('spid'));
  const got = (spid: number) => { let m = out.get(spid); if (!m) out.set(spid, (m = {})); return m; };
  for (const node of Array.from(timing.getElementsByTagNameNS(P, 'cMediaNode'))) {
    const spid = spidIn(node);
    if (!Number.isFinite(spid)) continue;
    const m = got(spid);
    const vol = node.getAttribute('vol')?.trim() ?? null;
    if (vol) {
      const v = vol.endsWith('%') ? Number(vol.slice(0, -1)) / 100 : Number(vol) / 100000;
      if (Number.isFinite(v) && v !== 0.8) m.vol = Math.max(0, Math.min(1, v));
    }
    if (/^(1|true)$/.test(node.getAttribute('mute') ?? '')) m.mute = true;
    if (Number(node.getAttribute('numSld') ?? 1) > 1) m.across = true;
    if (/^(0|false)$/.test(node.getAttribute('showWhenStopped') ?? '')) m.hide = true;
    const tn = Array.from(node.children).find((c) => c.localName === 'cTn');
    m.once = tn?.getAttribute('repeatCount') !== 'indefinite';
    if (/^(1|true)$/.test(node.parentElement?.getAttribute('fullScrn') ?? '')) m.full = true;
  }
  for (const cmd of Array.from(timing.getElementsByTagNameNS(P, 'cmd'))) {
    const spid = spidIn(cmd);
    if (!Number.isFinite(spid)) continue;
    // in a sequence set off by a click on the shape, or played when the slide comes in
    let el: Element | null = cmd, inter = false, node = '';
    while (el && el !== timing) {
      if (el.localName === 'cTn' && el.getAttribute('presetClass') === 'mediacall') node = el.getAttribute('nodeType') ?? '';
      if (el.localName === 'cTn' && el.getAttribute('nodeType') === 'interactiveSeq') inter = true;
      el = el.parentElement;
    }
    const m = got(spid);
    if (inter || node === 'clickEffect') m.start = 'click';
    else if (m.start !== 'click') m.start = 'auto';
  }
  return out;
}
