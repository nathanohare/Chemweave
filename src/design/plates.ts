// TLC plates and electrophoresis gels (Insert ▸ TLC Plate…, Insert ▸ Gel…): lanes of spots or
// bands typed as short lists ("0.45, 0.2 faint streak"), drawn as ordinary boxes, ovals, lines and
// text inside an invisible frame that keeps the numbers, so double-clicking it opens them again
// and resizing it draws it again to fill the new box (as energy diagrams do). The colours of the
// plate and spots follow the stain or the gel's dye; every one is a choice in the window.

import type { Caption, Doc, Entity, Frame, Shape } from '../model';
import type { Rect, Vec } from '../geom';
import type { Measure } from '../editor/arrange';
import { frameBox, frameMembers } from '../editor/frames';
import { shapeBox } from '../objects';
import { chemRuns } from '../text/chemtext';
import { labelParts, type LabelPart } from './energy';
import { drawMo, fromAtoms, type MoSpec } from './mo';
import { newDSplit } from './dsplit';
import { crystalSvg, type CrystalSpec } from './xray';
import { dataUrl } from '../render/images';
import { isInkId, ORBITAL_LOBE } from './geo';
import { trimEndWhere } from '../text/space-runs';
import { cropFraction, wholeSize } from '../render/crop';
import { frameRedrawn } from './frame-redrawn';
import { keepLabels, readLabels } from './frame-labels';

/** A TLC plate, a gel, or a molecular orbital diagram (design/mo.ts), which is kept and redrawn the same way. */
export type PlateKind = 'tlc' | 'gel' | 'mo' | 'crystal';

export interface PlateLane {
  /** Under a TLC lane or over a gel lane ("SM", "co", "P", "1"). */
  label: string;
  /** The spots (Rf) or bands (size) as typed: "0.45, 0.2 faint streak". */
  marks: string;
  /** A gel's size marker: its sizes are written beside the gel. */
  ladder?: boolean;
  /** The name's pieces when they hold more than `label` says (bold, italic, underline), typed in the window's rich box. */
  labelRich?: LabelPart[];
}

export interface PlateData {
  kind: PlateKind;
  lanes: PlateLane[];
  /** The stain (TLC_LOOKS) or the gel's dye (GEL_LOOKS). */
  look: string;
  /** The plate or gel's size in points. */
  w: number;
  h: number;
  /** TLC: write each spot's Rf beside it. */
  rf: boolean;
  /** TLC: the pencil lines at the start (origin) and the solvent front. */
  lines: boolean;
  /** Lane names. */
  labels: boolean;
  /** TLC: the spots can't be dragged (unlocked, dragging a spot up or down its lane changes its Rf). */
  locked?: boolean;
  /** A line under a TLC plate (the eluent: "20% EtOAc/hexanes") or under a gel. */
  note: string;
  /** The note's pieces when they hold more than `note` says (bold, italic, underline). */
  noteRich?: LabelPart[];
  /** Gel: what the sizes are in, and whether the marker's sizes are written beside it. */
  unit: 'bp' | 'kb' | 'kDa';
  sizes: boolean;
  /** An MO diagram's levels and titles. */
  mo?: MoSpec;
  /** A crystal structure from a CIF file (kind 'crystal'). */
  crystal?: CrystalSpec;
  /** How far the plate sits inside its frame on each side, as last drawn. */
  margins?: { l: number; t: number; r: number; b: number };
}

/** One spot or band read from a lane's text. */
export interface PlateMark {
  /** Rf (TLC) or size (gel). */
  at: number;
  /** 0 (barely there) to 1. */
  strength: number;
  /** Width relative to the usual. */
  size: number;
  /** TLC: how far it streaks down, in Rf. */
  tail: number;
  color?: string;
}

export interface TlcLook { id: string; name: string; plate: string; spot: string; /** Drawn as in a notebook: outlines only. */ outline?: boolean }
export interface GelLook { id: string; name: string; gel: string; band: string; well: string }

export const TLC_LOOKS: TlcLook[] = [
  { id: 'pencil', name: 'Notebook sketch (circled spots)', plate: '#ffffff', spot: '#333333', outline: true },
  { id: 'uv', name: 'UV 254 nm (dark spots on green)', plate: '#d8f0cf', spot: '#4a3c6e' },
  { id: 'kmno4', name: 'KMnO₄ (yellow on purple)', plate: '#c27bb3', spot: '#f1d27b' },
  { id: 'anisaldehyde', name: 'p-Anisaldehyde (colored spots on pink)', plate: '#f7e8ec', spot: '#7b3c8f' },
  { id: 'cam', name: 'CAM / Hanessian\'s (blue spots)', plate: '#eef3fb', spot: '#22408c' },
  { id: 'pma', name: 'Phosphomolybdic acid (dark green on yellow-green)', plate: '#e9eec3', spot: '#2c4a3b' },
  { id: 'vanillin', name: 'Vanillin (colored spots on cream)', plate: '#fbf6e9', spot: '#4f5d8a' },
  { id: 'ninhydrin', name: 'Ninhydrin (purple spots)', plate: '#ffffff', spot: '#9a3b8c' },
  { id: 'iodine', name: 'Iodine (brown spots)', plate: '#fbf4d8', spot: '#8a5a2b' },
];

export const GEL_LOOKS: GelLook[] = [
  { id: 'etbr', name: 'DNA, ethidium bromide (orange on black)', gel: '#151517', band: '#ffd08a', well: '#3a3a3f' },
  { id: 'sybr', name: 'DNA, SYBR (green on black)', gel: '#111613', band: '#b4f59a', well: '#2f3a32' },
  { id: 'inverted', name: 'DNA, inverted (black on white)', gel: '#ffffff', band: '#1a1a1a', well: '#9a9a9a' },
  { id: 'coomassie', name: 'Protein, Coomassie (blue on pale)', gel: '#eef1f7', band: '#25368f', well: '#b9c0d6' },
  { id: 'silver', name: 'Protein, silver stain (brown on cream)', gel: '#f3efe4', band: '#3d3022', well: '#c9bfa8' },
];

/** Marker sizes to start a ladder lane from: common DNA and protein markers. */
export const LADDERS: { id: string; name: string; unit: PlateData['unit']; sizes: number[] }[] = [
  { id: '1kb', name: '1 kb DNA ladder (10 to 0.5 kb)', unit: 'kb', sizes: [10, 8, 6, 5, 4, 3, 2, 1.5, 1, 0.5] },
  { id: '100bp', name: '100 bp DNA ladder (1500 to 100 bp)', unit: 'bp', sizes: [1500, 1200, 1000, 900, 800, 700, 600, 500, 400, 300, 200, 100] },
  { id: 'protein', name: 'Protein marker (250 to 10 kDa)', unit: 'kDa', sizes: [250, 150, 100, 75, 50, 37, 25, 20, 15, 10] },
];

/** The factor for converting band sizes, or null for incompatible units. */
export function gelSizeScale(from: PlateData['unit'], to: PlateData['unit']): number | null {
  if (from === to) return 1;
  if (from === 'kDa' || to === 'kDa') return null;
  return from === 'kb' ? 1000 : 0.001;
}

const COLOURS: Record<string, string> = {
  red: '#c0392b', pink: '#d4588f', orange: '#e08a2e', yellow: '#e2c23b', green: '#3f8f4f', blue: '#2b5bb5',
  purple: '#7b3c8f', violet: '#6b4bb0', brown: '#8a5a2b', black: '#222222', grey: '#777777', gray: '#777777', white: '#ffffff',
};

/** The spot colors offered in the TLC Plate window (words parseMarks reads). */
export const SPOT_COLORS = ['red', 'pink', 'orange', 'yellow', 'green', 'blue', 'purple', 'brown', 'black'] as const;

/** A spot color word's color ('blue' → '#2b5bb5'); only its own words, not 'constructor' and the like (review F438). */
export const spotColorHex = (name: string): string | undefined => (Object.prototype.hasOwnProperty.call(COLOURS, name) ? COLOURS[name] : undefined);

/** One spot as the TLC Plate window shows it: its Rf as typed, and how it looks. */
export interface SpotRow {
  rf: string;
  strength: '' | 'faint' | 'strong';
  size: '' | 'small' | 'large';
  streak: boolean;
  /** A color word ('blue') or '#rrggbb'; '' for the stain's own color. */
  color: string;
}

/** A lane's text as rows of spots (the words after each number read as parseMarks reads them). */
export function spotRows(text: string, kind: PlateKind = 'gel'): SpotRow[] {
  const out: SpotRow[] = [];
  for (const part of markParts(text, kind)) {
    const words = part.trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    const r: SpotRow = { rf: words[0], strength: '', size: '', streak: false, color: '' };
    for (const raw of words.slice(1)) {
      const w = raw.toLowerCase();
      if (/^(faint|weak|trace)$/.test(w)) r.strength = 'faint';
      else if (/^(strong|dark|heavy|intense)$/.test(w)) r.strength = 'strong';
      else if (/^(big|large|wide)$/.test(w)) r.size = 'large';
      else if (/^(small|tiny)$/.test(w)) r.size = 'small';
      else if (/^(streak|streaky|tail|tailing)$/.test(w)) r.streak = true;
      else if (spotColorHex(w)) r.color = w === 'grey' ? 'gray' : w;
      else if (/^#[0-9a-f]{6}$/.test(w)) r.color = w;
    }
    out.push(r);
  }
  return out;
}

/** Convert gel sizes, keeping the descriptions: "1500bp" (in the unit it names) and both ends of "100-500" too. A row that is no size is given back as it is. */
export function scaleBandSizes(rows: SpotRow[], from: PlateData['unit'], to: PlateData['unit']): SpotRow[] {
  return rows.map((row) => {
    const m = /^(\d+(?:\.\d*)?|\.\d+)(?:([-–−])(\d+(?:\.\d*)?|\.\d+))?(bp|kb|kda)?$/i.exec(row.rf.trim());
    const named = m?.[4]?.toLowerCase(), scale = gelSizeScale(named === 'kda' ? 'kDa' : named === 'bp' || named === 'kb' ? named : from, to);
    if (!m || scale === null) return row;
    const sized = (t: string): string => String(Number((Number(t) * scale).toPrecision(15)));
    return { ...row, rf: m[3] ? `${sized(m[1])}${m[2]}${sized(m[3])}` : sized(m[1]) };
  });
}

/**
 * One box's number with its comma as a point: a box is one spot or band, so "0,1" is 0.1 and "2,5"
 * is 2.5, never two, with a unit or an "about" sign beside it too ("~2,5kb"). In a gel a comma before
 * three digits is a thousands comma ("1,000" is 1000), except after a 0 ("0,500"); after three
 * digits or more ("200,100", "100,50") it separates two sizes. An Rf has no thousands. Anything else is left as typed (a list typed into one box,
 * "0.5, 0.3", "10,8,6" or "900,800,700", still makes one of each).
 */
function boxNumber(typed: string, kind: PlateKind): string {
  // (a sign before the number would hide it, and a comma left at its end says nothing)
  const text = trimEndWhere(typed.trim().replace(/^[~≈<>≤≥]\s*(?=[\d.,])/, ''), (c) => /[\s,;]/.test(c));
  const num = /^[\d.,]*/.exec(text)![0], rest = text.slice(num.length);
  if (kind !== 'tlc' && (THOUSANDS.test(num) || /^[1-9]\d\d,0\d\d$/.test(num))) return num.replace(',', '') + rest;
  if (kind !== 'tlc' && /^\d{3,},/.test(num)) return text;
  return /^\d*,\d+$/.test(num) ? num.replace(',', '.').replace(/^\./, '0.') + rest : text;
}

/** Rows of spots as a lane's text ("0.55 faint streak, 0.30"); rows with no Rf are left out. */
export function spotText(rows: SpotRow[], kind: PlateKind = 'gel'): string {
  return rows.filter((r) => r.rf.trim()).map((r) => [boxNumber(r.rf, kind), r.strength, r.size, r.streak ? 'streak' : '', r.color].filter(Boolean).join(' ')).join(', ');
}

/** How a spot looks, in words for its Description menu: "Normal", or "Faint, large, streak, blue". */
export function spotSummary(r: SpotRow): string {
  const parts = [r.strength, r.size, r.streak ? 'streak' : '', r.color.startsWith('#') ? 'custom color' : r.color].filter(Boolean);
  if (!parts.length) return 'Normal';
  const t = parts.join(', ');
  return t[0].toUpperCase() + t.slice(1);
}

/**
 * A lane's text with decimal commas as points: "0,45" is one spot at 0.45, not two spots (one at 0
 * and one at 45, which is no Rf). Only a 0 before the comma and a number after it that could
 * not be a spot of its own (over 1, or with two or more digits: "0,01") are read so: "0,1" stays
 * the baseline and the front. It follows a start, a space, a semicolon or a comma ("0,45,0,62" is
 * two spots). The text keeps its length, so places in it are places in the original.
 */
function decimalPoints(text: string): string {
  return text.replace(/(^|[\s;,])0,(\d+)(?!\d)/g, (all, lead: string, digits: string) => (Number(digits) > 1 || digits.length > 1 ? `${lead}0.${digits}` : all));
}

/** A size of thousands with its comma: 1,000 or 12,500 (never 0,500, and not 200,100, which is two sizes). */
const THOUSANDS = /^[1-9]\d?,\d{3}(?:\.\d+)?(?![\d,.])/;
/** A comma no list of sizes has: one before three digits that start with 0 (1,000 or 2,027). */
const ZERO_GROUP = /(?:^|,)[1-9]\d{0,2},0\d\d(?!\d)/;

/**
 * A gel lane's text without thousands commas: "1,000, 500" is two bands, 1000 and 500, not three.
 * A comma also separates sizes, and most sizes in base pairs have three digits, so only these are joined:
 * - three digits that start with 0 to the number before them ("1,000", "200,000"): no size is written so;
 * - with one of those in the text, or where a comma with a space (or a semicolon or line break) does the
 *   separating and every other comma could be a thousands comma, one digit and three ("1,500");
 * - in a text separated so, that has one of either, two digits and three ("12,500, 1,000").
 * Everything else stays a list, as saved by earlier versions: "200,100, 50", "900,800,700; 600", "75,100, 250".
 */
function thousandsJoined(text: string): string {
  const parts = text.split(/(;|\n|,(?=\s))/);
  const number = (p: string) => /^\s*([\d,.]*)/.exec(p)![1];
  const zero = parts.some((p) => ZERO_GROUP.test(number(p)));
  const spaced = parts.length > 1 && parts.every((p) => p === ',' || !number(p).includes(',') || THOUSANDS.test(number(p)) || /^[1-9]\d{0,2}(?:,\d{3}){0,2},0\d\d(?:\.\d+)?$/.test(number(p)));
  const sure = zero || (spaced && parts.some((p) => /^[1-9],/.test(number(p))));
  if (!sure) return text;
  return parts.map((p) => {
    const num = number(p);
    if (!num.includes(',') || p === ',') return p;
    if (spaced) return p.replace(num, num.replace(/,/g, ''));
    let out = '', lead = '', joined = false;
    const groups = num.split(',');
    for (const [i, g] of groups.entries()) {
      // (`lead`: the number a group could still belong to)
      // (once a group is joined, one starting with 0 after it is the same number's: 1,200,000)
      const join: boolean = (joined || /^[1-9]\d{0,2}(?:0\d\d)*$/.test(lead)) && /^0\d\d(?:\.\d+)?$/.test(g) || /^[1-9]$/.test(lead) && /^\d{3}(?:\.\d+)?$/.test(g)
        // (and two digits and three where a group starting with 0 follows: 12,500,000)
        || /^[1-9]\d$/.test(lead) && /^\d{3}$/.test(g) && /^0\d\d/.test(groups[i + 1] ?? '');
      out += (out && !join ? ',' : '') + g;
      lead = join ? (g.startsWith('0') ? lead + g : '') : g;
      joined = join;
    }
    return p.replace(num, out);
  }).join('');
}

/** A lane's text cut into its spots or bands, each a number with the words after it. */
function markParts(text: string, kind: PlateKind): string[] {
  return decimalPoints(kind === 'tlc' ? text : thousandsJoined(text)).split(/[,;\n]+/);
}

/** The spots or bands in a lane's text: numbers, each with words after it (faint, strong, big, small, streak, a colour). */
export function parseMarks(text: string, kind: PlateKind = 'gel'): PlateMark[] {
  const out: PlateMark[] = [];
  for (const part of markParts(text, kind)) {
    const words = part.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    const at = parseFloat(words[0].replace(',', '.'));
    if (!Number.isFinite(at) || at < 0) continue;
    const m: PlateMark = { at, strength: 0.85, size: 1, tail: 0 };
    for (const w of words.slice(1)) {
      if (/^(faint|weak|trace)$/.test(w)) m.strength = 0.4;
      else if (/^(strong|dark|heavy|intense)$/.test(w)) m.strength = 1;
      else if (/^(big|large|wide)$/.test(w)) m.size = 1.4;
      else if (/^(small|tiny)$/.test(w)) m.size = 0.65;
      else if (/^(streak|streaky|tail|tailing)$/.test(w)) m.tail = 0.12;
      else if (spotColorHex(w)) m.color = spotColorHex(w);
      else if (/^#[0-9a-f]{6}$/.test(w)) m.color = w;
    }
    out.push(m);
  }
  return out;
}

/** A colour part way from `a` (t = 0) to `b` (t = 1). */
export function mix(a: string, b: string, t: number): string {
  const p = (c: string, i: number) => parseInt(c.slice(1 + 2 * i, 3 + 2 * i), 16);
  const k = Math.max(0, Math.min(1, t));
  return '#' + [0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * k).toString(16).padStart(2, '0')).join('');
}

/** Rf of a spot, as written: two decimals. */
export const rfText = (rf: number): string => rf.toFixed(2);

/** A size as written beside a marker (whole numbers stay whole: 1000, 1.5, 0.5). */
export const sizeText = (s: number): string => String(Number(s.toPrecision(4)));

/**
 * Where a band of `size` runs to, from 0 (the top of the run) to 1 (the bottom): log-linear,
 * as fragments run in a gel, between the largest and smallest sizes on it (with a little room).
 */
export function bandPosition(size: number, biggest: number, smallest: number): number {
  if (!(size > 0) || !(biggest > 0) || !(smallest > 0)) return 0.5;
  if (biggest <= smallest) return 0.5;
  const hi = Math.log10(biggest), lo = Math.log10(smallest), room = (hi - lo) * 0.06;
  return Math.max(0, Math.min(1, (hi + room - Math.log10(size)) / (hi - lo + 2 * room)));
}

export interface PlateParts { captions: number[]; arrows: number[]; shapes: number[] }

/** Starting lanes for a new plate or gel. */
export function newPlate(kind: PlateKind, L: number, unit?: PlateData['unit']): PlateData {
  if (kind === 'crystal') return { kind, look: '', w: Math.round(20 * L), h: Math.round(14 * L), rf: false, lines: false, labels: true, note: '', unit: 'bp', sizes: false, lanes: [] };
  if (kind === 'mo') {
    // H₂ to start with, medium size; the setup window or Side Panel sets the atoms
    return { kind, look: '', w: Math.round(15 * L), h: Math.round(12 * L), rf: false, lines: false, labels: true, note: '', unit: 'bp', sizes: false, lanes: [], mo: { ...fromAtoms('H', 'H')!, labelBack: 'white' } };
  }
  if (kind === 'tlc') {
    return {
      kind, look: 'pencil', w: Math.round(9 * L), h: Math.round(11 * L), rf: true, lines: true, labels: true, note: '', unit: 'bp', sizes: true,
      lanes: [{ label: 'SM', marks: '0.55' }, { label: 'co', marks: '0.55, 0.30' }, { label: 'rxn', marks: '0.55 faint, 0.30' }],
    };
  }
  // a gel in the unit last used (the Gel window remembers it): the 1 kb marker and the sample
  // bands written in bp when that is the unit, the protein marker and protein-sized bands for kDa,
  // so the bands are never read in a unit they weren't written in
  if (unit === 'kDa') {
    const protein = LADDERS.find((l) => l.unit === 'kDa')!;
    return {
      kind, look: 'etbr', w: Math.round(12 * L), h: Math.round(11 * L), rf: false, lines: false, labels: true, note: '', unit: 'kDa', sizes: true,
      lanes: [{ label: 'M', marks: protein.sizes.join(', '), ladder: true }, { label: '1', marks: '50' }, { label: '2', marks: '50, 25 faint' }],
    };
  }
  const ladder = LADDERS[0];
  const k = unit === 'bp' ? 1000 : 1;
  const sized = (xs: number[]) => xs.map((x) => Math.round(x * k * 1000) / 1000).join(', ');
  return {
    kind, look: 'etbr', w: Math.round(12 * L), h: Math.round(11 * L), rf: false, lines: false, labels: true, note: '', unit: unit === 'bp' ? 'bp' : ladder.unit, sizes: true,
    lanes: [{ label: 'M', marks: sized(ladder.sizes), ladder: true }, { label: '1', marks: sized([3]) }, { label: '2', marks: `${sized([3])}, ${sized([1.2])} faint` }],
  };
}

/** A new d-orbital splitting diagram (an MO diagram with MoSpec.dsplit): Co³⁺, octahedral and low spin to start with; the setup window or Side Panel changes it. */
export function newDSplitPlate(L: number): PlateData {
  return { kind: 'mo', look: '', w: Math.round(15 * L), h: Math.round(11 * L), rf: false, lines: false, labels: true, note: '', unit: 'bp', sizes: false, lanes: [], mo: newDSplit() };
}

/**
 * Draw the plate or gel with its top left corner at `at`. Returns what was made (the caller puts
 * it in a frame). Call inside an edit.
 */
export function drawPlate(doc: Doc, m: Measure, d: PlateData, at: Vec): PlateParts {
  if (d.kind === 'mo') return d.mo ? drawMo(doc, m, d.mo, at, d.w, d.h) : { captions: [], arrows: [], shapes: [] };
  if (d.kind === 'crystal') return { captions: [], arrows: [], shapes: [] };
  const out: PlateParts = { captions: [], arrows: [], shapes: [] };
  const lw = doc.style.lineWidth, L = doc.style.bondLength;
  const n = Math.max(1, d.lanes.length);
  const laneW = d.w / n;
  const x = (k: number) => at.x + (k + 0.5) * laneW;
  const gap = 0.3 * L;
  const caption = (text: string, target: Vec, anchor: 'above' | 'below' | 'left' | 'right', extra: Partial<Caption> = {}, color?: string, rich?: LabelPart[]): Rect => {
    // (a name typed with its looks in the window keeps them: its pieces, while they still spell its text)
    const runs = (rich ? labelParts(text, rich) : chemRuns(text)).map((r) => (color ? { ...r, color } : r));
    const c = doc.addCaption({ x: 0, y: 0, runs, justify: 'left', chem: false, ...extra });
    const b = m.captionBox(c);
    const w = b.x2 - b.x1, h = b.y2 - b.y1;
    const want = anchor === 'above' ? { x: target.x - w / 2, y: target.y - h } : anchor === 'below' ? { x: target.x - w / 2, y: target.y }
      : anchor === 'left' ? { x: target.x - w, y: target.y - h / 2 } : { x: target.x, y: target.y - h / 2 };
    doc.updateCaption(c.id, { x: want.x - b.x1, y: want.y - b.y1 });
    out.captions.push(c.id);
    return m.captionBox(doc.captions.get(c.id)!);
  };
  const shape = (s: Omit<Shape, 'id'>) => out.shapes.push(doc.addShape(s).id);

  if (d.kind === 'tlc') {
    const look = TLC_LOOKS.find((t) => t.id === d.look) ?? TLC_LOOKS[0];
    shape({ kind: 'rect', x1: at.x, y1: at.y, x2: at.x + d.w, y2: at.y + d.h, filled: look.plate !== '#ffffff', fillColor: look.plate, color: '#000000' });
    const { origin, front, yOf, r0 } = tlcGeometry(d, at, L);
    if (d.lines) {
      shape({ kind: 'line', x1: at.x, y1: origin, x2: at.x + d.w, y2: origin, color: '#6b6b6b', lineWidth: lw * 0.6 });
      shape({ kind: 'line', x1: at.x, y1: front, x2: at.x + d.w, y2: front, color: '#6b6b6b', lineWidth: lw * 0.6, dashed: true });
    }
    const small = { size: Math.round(doc.style.captionSize * 0.8 * 10) / 10 };
    // every spot's box, so a value is not put on another spot (of its own lane or the next one)
    const laneMarks = d.lanes.map((lane, k) => {
      const cx = x(k);
      const marks = parseMarks(lane.marks, 'tlc');
      const boxes: Rect[] = marks.map((s) => {
        const rx = r0 * s.size, ry = rx * 0.72;
        return { x1: cx - rx, y1: yOf(s.at) - ry, x2: cx + rx, y2: yOf(Math.max(0, s.at - s.tail)) + ry };
      });
      return { cx, marks, boxes };
    });
    // spot boxes and placed values, filed by lane and by row, so each value is tested only against its neighbors
    const cell = Math.max(gap, d.h / 400, 1e-6);
    const grid = new Map<string, Rect[]>();
    const laneOf = (v: number) => Math.max(0, Math.min(n - 1, Math.floor((v - at.x) / laneW)));
    const rowOf = (v: number) => Math.floor((v - at.y) / cell);
    const cellsOf = (b: Rect, each: (key: string) => void) => {
      for (let l = laneOf(b.x1); l <= laneOf(b.x2); l++) for (let r = rowOf(b.y1); r <= rowOf(b.y2); r++) each(`${l},${r}`);
    };
    const file = (b: Rect) => cellsOf(b, (key) => { const list = grid.get(key); if (list) list.push(b); else grid.set(key, [b]); });
    // how many spots and values `b` covers, counting no further than `most` (so a crowded lane stays quick)
    const count = (b: Rect, most: number) => {
      const found = new Set<Rect>();
      cellsOf(b, (key) => {
        for (const o of grid.get(key) ?? []) {
          if (found.size >= most) return;
          if (b.x1 < o.x2 && b.x2 > o.x1 && b.y1 < o.y2 && b.y2 > o.y1) found.add(o);
        }
      });
      return found.size;
    };
    const hits = (b: Rect) => count(b, 1) > 0;
    for (const { boxes } of laneMarks) boxes.forEach(file);
    const lines = d.lines ? [front, origin] : [];
    laneMarks.forEach(({ cx, marks, boxes }) => {
      marks.forEach((s, i) => {
        const rx = r0 * s.size;
        const { y1: top, y2: bottom } = boxes[i];
        const ink = s.color ?? look.spot;
        if (look.outline) {
          shape({ kind: 'oval', x1: cx - rx, y1: top, x2: cx + rx, y2: bottom, color: ink, dashed: s.strength < 0.6, lineWidth: lw });
        } else {
          shape({ kind: 'oval', x1: cx - rx, y1: top, x2: cx + rx, y2: bottom, filled: true, fillColor: mix(look.plate, ink, s.strength), color: mix(look.plate, ink, s.strength), lineWidth: 0 });
        }
        if (d.rf) {
          // Center the value over its spot so it does not run into the next lane; when that would put it
          // on a spot, an earlier value, or across the solvent front or the plate's edge, put it below the
          // spot, or else beside it (right, then left). A value wider than its lane is slid inside the
          // plate and may reach over the next lane where nothing is there; when no place is clear, the one
          // that covers the fewest spots and values is used.
          const r = caption(rfText(s.at), { x: cx, y: top - gap * 0.4 }, 'above', { runs: [{ text: rfText(s.at), ...small }] });
          const w = r.x2 - r.x1, h = r.y2 - r.y1;
          const slid = (b: Rect): Rect => {
            const dx = b.x1 < at.x ? at.x - b.x1 : b.x2 > at.x + d.w ? Math.max(at.x - b.x1, at.x + d.w - b.x2) : 0;
            return dx ? { ...b, x1: b.x1 + dx, x2: b.x2 + dx } : b;
          };
          const mid = yOf(s.at);
          const tries = [
            r,
            { x1: r.x1, y1: bottom + gap * 0.4, x2: r.x2, y2: bottom + gap * 0.4 + h },
            { x1: cx + rx + gap * 0.4, y1: mid - h / 2, x2: cx + rx + gap * 0.4 + w, y2: mid + h / 2 },
            { x1: cx - rx - gap * 0.4 - w, y1: mid - h / 2, x2: cx - rx - gap * 0.4, y2: mid + h / 2 },
          ].map(slid);
          const fits = (b: Rect) => b.y1 >= at.y && b.y2 <= at.y + d.h && !lines.some((y) => b.y1 < y && b.y2 > y);
          const score = (b: Rect) => count(b, 8) + (fits(b) ? 0 : 1);
          const inLane = (b: Rect) => b.x1 >= cx - laneW / 2 && b.x2 <= cx + laneW / 2 && fits(b) && !hits(b);
          const best = tries.find(inLane) ?? tries.find((b) => fits(b) && !hits(b))
            ?? tries.reduce((p, q) => (score(q) < score(p) ? q : p));
          if (best !== r) {
            const id = out.captions[out.captions.length - 1], c = doc.captions.get(id)!;
            doc.updateCaption(id, { x: c.x + best.x1 - r.x1, y: c.y + best.y1 - r.y1 });
          }
          file(best);
        }
      });
    });
    let bottom = at.y + d.h + gap * 0.6;
    if (d.labels) {
      let lowest = bottom;
      d.lanes.forEach((lane, k) => { if (lane.label.trim()) lowest = Math.max(lowest, caption(lane.label.trim(), { x: x(k), y: bottom }, 'below', {}, undefined, lane.labelRich).y2); });
      bottom = lowest + gap * 0.4;
    }
    if (d.note.trim()) caption(d.note.trim(), { x: at.x + d.w / 2, y: bottom }, 'below', {}, undefined, d.noteRich);
    return out;
  }

  // a gel: wells along the top, bands run down by size (log scale), marker sizes on the left
  const look = GEL_LOOKS.find((g) => g.id === d.look) ?? GEL_LOOKS[0];
  shape({ kind: 'rect', x1: at.x, y1: at.y, x2: at.x + d.w, y2: at.y + d.h, filled: true, fillColor: look.gel, color: look.gel === '#ffffff' ? '#000000' : look.gel, lineWidth: look.gel === '#ffffff' ? lw : 0 });
  // (nothing has a size of 0, and a log scale has no place for it: such a band is not drawn)
  const lanes = d.lanes.map((l) => ({ lane: l, marks: parseMarks(l.marks).filter((q) => q.at > 0) }));
  const all = lanes.flatMap((l) => l.marks.map((q) => q.at));
  const biggest = all.length ? Math.max(...all) : 1, smallest = all.length ? Math.min(...all) : 1;
  const runTop = at.y + d.h * 0.11, runBottom = at.y + d.h * 0.95;
  const yOf = (size: number) => runTop + bandPosition(size, biggest, smallest) * (runBottom - runTop);
  const wellW = laneW * 0.66, wellH = Math.max(lw * 2, d.h * 0.035);
  const bandH = Math.max(lw * 2, d.h * 0.018);
  lanes.forEach(({ marks }, k) => {
    const cx = x(k);
    shape({ kind: 'rect', x1: cx - wellW / 2, y1: at.y + d.h * 0.04, x2: cx + wellW / 2, y2: at.y + d.h * 0.04 + wellH, filled: true, fillColor: look.well, color: look.well, lineWidth: 0 });
    for (const b of marks) {
      const h = bandH * b.size, y = yOf(b.at);
      const ink = mix(look.gel, b.color ?? look.band, b.strength);
      shape({ kind: 'rect', x1: cx - (wellW / 2) * 0.97, y1: y - h / 2, x2: cx + (wellW / 2) * 0.97, y2: y + h / 2, filled: true, fillColor: ink, color: ink, lineWidth: 0, rounded: true, radius: h / 2 });
    }
  });
  if (d.sizes) {
    // the marker lanes' sizes, down the left side (one column for every marker)
    const marked = new Set<number>();
    for (const { lane, marks } of lanes) if (lane.ladder) for (const q of marks) marked.add(q.at);
    let left = at.x - gap * 0.5;
    if (marked.size) {
      let widest = 0;
      // top to bottom; a size whose label would sit on the one above is left out (its band still shows)
      let below = -Infinity;
      for (const s of [...marked].sort((p, q) => q - p)) {
        const y = yOf(s);
        if (y - below < doc.style.captionSize * 0.95) continue;
        const r = caption(sizeText(s), { x: left, y }, 'left');
        below = y;
        widest = Math.max(widest, r.x2 - r.x1);
      }
      caption(d.unit, { x: left - widest / 2, y: runTop - gap * 1.2 }, 'above');
      left -= widest;
    }
  }
  if (d.labels) d.lanes.forEach((lane, k) => { if (lane.label.trim()) caption(lane.label.trim(), { x: x(k), y: at.y - gap * 0.4 }, 'above', {}, undefined, lane.labelRich); });
  if (d.note.trim()) caption(d.note.trim(), { x: at.x + d.w / 2, y: at.y + d.h + gap * 0.6 }, 'below', {}, undefined, d.noteRich);
  return out;
}

/** What Lock spots does (behind its "i" in the TLC Plate window and the details panel). */
export const LOCK_SPOTS_INFO = 'Locked spots can\'t be dragged. Unlocked, drag a spot up or down its lane to change its Rf (from 0 at the start line to 1 at the solvent front).';

/** Where a TLC plate's start line (Rf 0) and solvent front (Rf 1) are, how far up a spot of Rf `rf` sits, and a spot's usual half-width. */
export function tlcGeometry(d: PlateData, at: Vec, L: number): { origin: number; front: number; laneW: number; r0: number; yOf: (rf: number) => number } {
  const origin = at.y + d.h * 0.88, front = at.y + d.h * 0.08;
  const laneW = d.w / Math.max(1, d.lanes.length);
  return { origin, front, laneW, r0: Math.min(laneW * 0.2, 0.45 * L), yOf: (rf: number) => origin - Math.max(0, Math.min(1, rf)) * (origin - front) };
}

/** The Rf at height `y` on a TLC plate drawn at `at`: kept between 0 (the start line) and 1 (the solvent front), to two decimals. */
export function rfAtY(d: PlateData, at: Vec, L: number, y: number): number {
  const { origin, front } = tlcGeometry(d, at, L);
  const rf = (origin - y) / (origin - front || 1);
  return Math.round(Math.max(0, Math.min(1, rf)) * 100) / 100;
}

/** The spot under `p` on a TLC plate drawn at `at` (its lane, and which of the lane's spots), if any. */
export function tlcSpotAt(d: PlateData, at: Vec, L: number, p: Vec): { lane: number; index: number } | null {
  if (d.kind !== 'tlc') return null;
  const { laneW, r0, yOf } = tlcGeometry(d, at, L);
  const lane = Math.floor((p.x - at.x) / laneW);
  if (lane < 0 || lane >= d.lanes.length) return null;
  const cx = at.x + (lane + 0.5) * laneW;
  let best: { lane: number; index: number } | null = null, bestD = Infinity;
  parseMarks(d.lanes[lane].marks, 'tlc').forEach((s, index) => {
    const rx = r0 * s.size, ry = rx * 0.72;
    const top = yOf(s.at) - ry, bottom = yOf(Math.max(0, s.at - s.tail)) + ry;
    // (a little slack round small spots, so they are easy to catch)
    const slack = Math.max(0, 0.15 * L - ry);
    if (Math.abs(p.x - cx) > rx + slack || p.y < top - slack || p.y > bottom + slack) return;
    const dist = Math.abs(p.y - yOf(s.at));
    if (dist < bestD) { bestD = dist; best = { lane, index }; }
  });
  return best;
}

/** A lane's text with its `index`th spot (as parseMarks counts them) at Rf `rf`; the words after the number stay. */
export function setMarkAt(text: string, index: number, rf: number): string {
  let n = 0;
  // (the spots are found in the text with its decimal points, but only the one moved is written again: the others stay as typed)
  return decimalPoints(text).replace(/[^,;\n]+/g, (part, at0: number) => {
    const own = text.slice(at0, at0 + part.length);
    const lead = part.match(/^(\s*)(\S+)/);
    if (!lead) return own;
    const at = parseFloat(lead[2].replace(',', '.'));
    if (!Number.isFinite(at) || at < 0) return own;
    return n++ === index ? lead[1] + rfText(rf) + own.slice(lead[0].length) : own;
  });
}

/** Where the plate goes in its frame's box, and its size (when drawn again, or resized by hand). */
export function plateFromBox(b: Rect, d: PlateData, L: number): { at: Vec; w: number; h: number } {
  const g = d.margins ?? { l: 0.3 * L, t: 0.3 * L, r: 0.3 * L, b: 0.3 * L };
  // (one that Scale has made smaller keeps its size)
  const least = (now: number): number => (now > 0 ? Math.min(2 * L, now) : 2 * L);
  return { at: { x: b.x1 + g.l, y: b.y1 + g.t }, w: Math.max(least(d.w), b.x2 - b.x1 - g.l - g.r), h: Math.max(least(d.h), b.y2 - b.y1 - g.t - g.b) };
}

/**
 * Whether a shape in a plate's frame is one the plate drew (drawn again with it) rather than one
 * put on it: its lines, boxes and ovals, and an MO diagram's p-orbital and hybrid lobes (review F064).
 */
function drewIt(sh: Shape, frame: Shape): boolean {
  if (sh.kind === 'line' || sh.kind === 'rect' || sh.kind === 'oval') return true;
  return sh.kind === 'geo' && (isInkId(sh.geo) || (sh.geo === ORBITAL_LOBE && frame.plate?.kind === 'mo'));
}

/**
 * Draw a plate in a frame of its own with its top left at `at`, or draw the one in frame `id`
 * again (what it drew before goes; structures and pictures put on it stay). Returns the frame's
 * id. Call inside an edit.
 */
export function putPlate(doc: Doc, m: Measure, d: PlateData, at: Vec, id?: number): number {
  const old = id !== undefined ? doc.shapes.get(id) : undefined;
  // (a frame changed in another program is redrawn too, in this edit's undo step; review F1d-R01)
  frameRedrawn(doc, old);
  if (d.kind === 'crystal') return putCrystal(doc, d, at, old);
  const was = readLabels(doc, old);
  const kept: Pick<Frame, 'atoms' | 'shapes'> = { atoms: [], shapes: [] };
  if (old?.frame) {
    const f = old.frame;
    for (const c of f.captions) doc.removeCaption(c);
    for (const r of f.arrows) doc.removeArrow(r);
    for (const s of f.shapes) {
      const sh = doc.shapes.get(s);
      if (sh && drewIt(sh, old)) doc.removeShape(s); else if (sh) kept.shapes.push(s);
    }
    kept.atoms = f.atoms.filter((a) => doc.atoms.has(a));
  }
  const parts = drawPlate(doc, m, d, at);
  const pad = 0.3 * doc.style.bondLength;
  const frame: Frame = { atoms: kept.atoms, captions: parts.captions, arrows: parts.arrows, shapes: [...parts.shapes, ...kept.shapes], padX: pad, padY: pad, fit: true };
  const b = frameBox(doc, frame, m) ?? { x1: at.x, y1: at.y, x2: at.x + d.w, y2: at.y + d.h };
  const r = (v: number) => Math.round(v * 100) / 100;
  const plate: PlateData = { ...d, margins: { l: r(at.x - b.x1), t: r(at.y - b.y1), r: r(b.x2 - at.x - d.w), b: r(b.y2 - at.y - d.h) } };
  const name = d.kind === 'tlc' ? 'TLC plate' : d.kind === 'gel' ? 'Gel' : d.mo?.dsplit ? 'd-Orbital splitting diagram' : 'MO diagram';
  // (looks set on its labels by hand stay)
  const madeLabels = keepLabels(doc, was, frame);
  if (old) { doc.updateShape(old.id, { ...b, frame, plate, madeLabels, editedOutside: undefined }); return old.id; }
  return doc.addShape({ kind: 'geo', geo: 'rect', ...b, filled: false, lineWidth: 0, color: '#000000', frame, plate, name, madeLabels }).id;
}

/** A crystal structure as an SVG data URL, `w` × `h` points. */
export function crystalSrc(c: CrystalSpec, w: number, h: number): string {
  return dataUrl(new TextEncoder().encode(crystalSvg(c, w, h)), 'image/svg+xml');
}

/**
 * A crystal structure: one picture that keeps the structure (double-click it to open it again),
 * not dozens of ovals, lines and labels, so it is quick to draw and goes to ChemDraw and Office
 * whole. One placed before (a frame round its shapes) becomes a picture in the frame's place;
 * structures and pictures put on it stay.
 */
function putCrystal(doc: Doc, d: PlateData, at: Vec, old: Shape | undefined): number {
  // (cropped, the box shows part of it: the whole is drawn at its own size and the crop stays. Its size, not
  // changed in its window, is what the box shows it at: one cropped by an earlier version kept the box's)
  const crop = old?.kind === 'picture' ? old.crop : undefined;
  const whole = crop && old?.plate ? wholeSize(old) : d;
  // (a size can come back from the window rounded: that is no change)
  const same = (was: number | undefined, now: number) => was === now || (was !== undefined && Math.round(was) === now);
  const w = same(old?.plate?.w, d.w) ? whole.w : d.w, h = same(old?.plate?.h, d.h) ? whole.h : d.h;
  const plate: PlateData = { ...d, w, h, margins: { l: 0, t: 0, r: 0, b: 0 } };
  const look = {
    x1: at.x, y1: at.y, x2: at.x + w * cropFraction(crop?.l ?? 0, crop?.r ?? 0), y2: at.y + h * cropFraction(crop?.t ?? 0, crop?.b ?? 0),
    src: d.crystal ? crystalSrc(d.crystal, w, h) : '', px: { w: Math.round(w), h: Math.round(h) }, plate,
  };
  if (old?.kind === 'picture') { doc.updateShape(old.id, { ...look, editedOutside: undefined }); return old.id; }
  if (old?.frame) {
    const f = old.frame;
    for (const c of f.captions) doc.removeCaption(c);
    for (const r of f.arrows) doc.removeArrow(r);
    for (const s of f.shapes) {
      const sh = doc.shapes.get(s);
      if (sh && drewIt(sh, old)) doc.removeShape(s);
    }
    doc.removeShape(old.id);
  }
  return doc.addShape({ kind: 'picture', ...look, name: 'Crystal structure', ...(old?.z !== undefined ? { z: old.z } : {}) }).id;
}

/** The plate or gel a thing belongs to (its frame's id), if any. */
export function plateFrameOf(doc: Doc, kind: 'atom' | 'bond' | 'caption' | 'arrow' | 'shape', id: number): number | null {
  if (kind === 'shape' && doc.shapes.get(id)?.plate) return id;
  for (const s of doc.shapes.values()) {
    if (!s.plate || !s.frame) continue;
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

/** At the end of a change: a plate whose frame was resized by hand is drawn again to fill it. */
export function refitPlates(doc: Doc, before: ReadonlyMap<string, Entity | null>, m: Measure): void {
  for (const s of [...doc.shapes.values()]) {
    if (!s.plate || !(s.frame || s.kind === 'picture')) continue;
    const old = before.get('s' + s.id) as Shape | null | undefined;
    if (!old) continue;
    const a = shapeBox(old), b = shapeBox(s);
    if (Math.abs(a.x1 - b.x1) + Math.abs(a.y1 - b.y1) + Math.abs(a.x2 - b.x2) + Math.abs(a.y2 - b.y2) < 1e-6) continue;
    if (!s.frame) {
      // a crystal structure's picture resized: drawn again at its new size (its labels keep their size in points)
      // (the size of the whole of it: cropped, the picture is as big as it was and is not drawn again)
      const { w, h } = wholeSize(s);
      const sized = Math.abs(b.x2 - b.x1 - (a.x2 - a.x1)) + Math.abs(b.y2 - b.y1 - (a.y2 - a.y1)) > 1e-6;
      if (s.plate.crystal && sized && Math.abs(w - s.plate.w) + Math.abs(h - s.plate.h) > 1e-3 && w > 1 && h > 1) {
        doc.updateShape(s.id, { src: crystalSrc(s.plate.crystal, w, h), px: { w: Math.round(w), h: Math.round(h) }, plate: { ...s.plate, w, h } });
      }
      continue;
    }
    const f = s.frame;
    const touched = f.captions.some((id) => before.has('c' + id)) || f.arrows.some((id) => before.has('r' + id)) || f.shapes.some((id) => before.has('s' + id));
    if (touched) continue;
    const p = plateFromBox(b, s.plate, doc.style.bondLength);
    putPlate(doc, m, { ...s.plate, w: p.w, h: p.h }, p.at, s.id);
  }
}
