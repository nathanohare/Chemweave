// Small marks on atoms that aren't part of the label: the atom number shown with the ' key,
// and the numbered diamond of a point of attachment (the . key).
//
// Where ChemDraw 25 puts an atom number was measured on the maintainer's PC (numbers in type 0.75 times the
// label size, LS): beside an unlabelled atom the number's near edge is 0.19 LS (left) or 0.24 LS
// (right) from the atom with its baseline about level with it, or centred 0.31 LS above or below;
// beside a label it sits at a corner of the label like a superscript or subscript, or centred
// under it. ChemDraw picks the side that is most open between the bonds (above the atom, then
// to the left, when sides are equally open) and avoids labels already there; see
// StereoPlacer.number.

import type { Atom, Doc } from '../model';
import type { Rect } from '../geom';
import { bondWidths } from '../style';

const CAP = 0.716; // Arial cap height / font size

export interface NumberPlace { x: number; y: number; size: number }

/** One place an atom's number can go: its direction from the atom in degrees (anticlockwise from the right). */
export interface NumberSlot { dir: number; p: NumberPlace }

/** The size of an atom number for a label size. */
export const numberSize = (labelSize: number) => 0.75 * labelSize;

/**
 * The six places an atom's number can go (the start of its baseline), around the atom or around
 * `labelBox`, the box round its label when it has one. `w` is the number's width.
 */
export function numberSlots(a: Atom, labelSize: number, w: number, labelBox?: Rect | null): NumberSlot[] {
  const L = labelSize, size = numberSize(L), cap = CAP * size;
  const at = (dir: number, x: number, y: number): NumberSlot => ({ dir, p: { x, y, size } });
  if (labelBox) {
    const b = labelBox, cx = (b.x1 + b.x2) / 2;
    // (the box is the label's capitals, from cap height to the lowest baseline)
    return [
      at(90, cx - w / 2, b.y1 - 0.38 * L),
      at(150, b.x1 - 0.1 * L - w, b.y1 + 0.1 * L),
      at(210, b.x1 - 0.063 * L - w, b.y2 + 0.27 * L),
      at(270, cx - w / 2, b.y2 + 0.92 * L),
      at(330, b.x2 + 0.063 * L, b.y2 + 0.27 * L),
      at(30, b.x2 + 0.1 * L, b.y1 + 0.1 * L),
    ];
  }
  return [
    at(90, a.x - w / 2, a.y - 0.31 * L),
    at(150, a.x - 0.19 * L - w, a.y),
    at(210, a.x - 0.19 * L - w, a.y + 0.05 * L + cap),
    at(270, a.x - w / 2, a.y + 0.31 * L + cap),
    at(330, a.x + 0.24 * L, a.y + 0.05 * L + cap),
    at(30, a.x + 0.24 * L, a.y - 0.06 * L),
  ];
}

/** Atom-map colours (Chemistry ▸ Map Atoms), one for each number in turn. */
export const MAP_COLOURS = ['#ffd27a', '#9fd3ff', '#b8e6a0', '#f7a8c4', '#c9b6f2', '#ffb48a', '#8fe0d4', '#e6e08a', '#a8b8ff', '#f2b6e6', '#c4e3b0', '#ffc2a8'];
// (a safe modulo: a number of 0, below 0, with a fraction, or not finite at all still gives a colour, never undefined)
export const mapColour = (n: number): string => MAP_COLOURS[(((Number.isFinite(n) ? Math.trunc(n) : 0) - 1) % MAP_COLOURS.length + MAP_COLOURS.length) % MAP_COLOURS.length];
/** ChemDraw's grey for a map number and its box. */
export const MAP_GREY = '#808080';

/** Whether an atom's number is its atom-map number (Chemistry ▸ Map Atoms), drawn in a box. */
export const isMapNumber = (a: Atom): boolean => !!a.mapNo && a.atomNumber === String(a.mapNo);

/** What changes with a number given to an atom by hand: on a mapped atom it is the atom's own, also when it equals the map number (Atom.ownNumber). */
export const numberByHand = (a: Atom, text: string | undefined): Pick<Atom, 'atomNumber' | 'ownNumber'> =>
  ({ atomNumber: text, ...(a.mapNo ? { ownNumber: text === String(a.mapNo) || undefined } : {}) });

/** The space between a map number and its box. */
export const mapPad = (size: number): number => 0.3 * size;

/** The rounded box round a map number whose text starts at `p` and is `w` wide. */
export function mapBox(p: NumberPlace, w: number): Rect {
  const b = numberBox(p, w), pad = mapPad(p.size);
  return { x1: b.x1 - pad, y1: b.y1 - pad, x2: b.x2 + pad, y2: b.y2 + pad };
}

/** The box a number covers, from where its text starts (digits reach cap height and no lower). */
export function numberBox(p: NumberPlace, w: number): Rect {
  return { x1: p.x, y1: p.y - CAP * p.size, x2: p.x + w, y2: p.y };
}

/** The black diamond of a numbered point of attachment: its half-width, from the label size. */
export function attachDiamondSize(labelSize: number): number {
  return 0.6 * labelSize;
}

/** The asterisk of a star point of attachment: the length of each of its arms, from the label size. */
export function attachStarSize(labelSize: number): number {
  return 0.32 * labelSize;
}

/** The shaded ball of a polymer bead point of attachment: its radius, from the label size. */
export function attachBeadSize(labelSize: number): number {
  return 0.65 * labelSize;
}

/** The wavy line of a point of attachment: how many waves it has, each half the bold width long, and half its length. */
export function attachWaveSize(labelSize: number, boldWidth: number): { waves: number; half: number } {
  const waves = Math.max(2, Math.min(60, Math.round((1.5 * labelSize + 3) / (boldWidth / 2))));
  return { waves, half: (waves * boldWidth) / 4 };
}

/** `box` with room for the marks of the points of attachment among `atoms` (the wavy line across a bond's end, the star, the ball, the diamond). */
export function withAttachMarks(doc: Doc, atoms: Iterable<number>, box: Rect): Rect {
  const out = { ...box };
  const take = (a: Atom, w: number, h: number) => {
    out.x1 = Math.min(out.x1, a.x - w); out.x2 = Math.max(out.x2, a.x + w);
    out.y1 = Math.min(out.y1, a.y - h); out.y2 = Math.max(out.y2, a.y + h);
  };
  for (const id of atoms) {
    const a = doc.atoms.get(id);
    if (!a?.attach) continue;
    if (a.attach === 'Wavy') {
      for (const bid of doc.adj.get(id) ?? []) {
        const b = doc.bonds.get(bid)!, o = doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!;
        const len = Math.hypot(o.x - a.x, o.y - a.y);
        if (!len) continue;
        const { half } = attachWaveSize(doc.style.labelSize * (b.s ?? 1), bondWidths(doc.style, b).boldWidth);
        take(a, (half * Math.abs(o.y - a.y)) / len, (half * Math.abs(o.x - a.x)) / len);
      }
    } else {
      const size = doc.style.labelSize * (a.s ?? 1);
      const r = a.attach === 'Star' ? attachStarSize(size) : a.attach === 'PolymerBead' ? attachBeadSize(size) : attachDiamondSize(size);
      take(a, r, r);
    }
  }
  return out;
}

/** Whether an attachment point is drawn as a black diamond, with its number in it when it has one: also a kind a file names that this program doesn't know, so that it shows. */
export function hasAttachDiamond(a: Atom): boolean {
  return !!a.attach && !['Wavy', 'Star', 'PolymerBead'].includes(a.attach);
}

/** Whether an atom's H-Dash goes over it, not under: a bond runs straight down from it. */
export function hDotOver(doc: Doc, a: Atom): boolean {
  return doc.neighbors(a.id).some((n) => n.y > a.y && Math.abs(n.x - a.x) < 0.02 * (n.y - a.y));
}

/** A ring-fusion H on an atom (H-Dot or H-Dash) as shapes to fill, `lw` the atom's line width. */
export function traceHDot(ctx: Pick<CanvasRenderingContext2D, 'arc' | 'rect'>, kind: 'dot' | 'dash', at: { x: number; y: number }, lw: number, over: boolean): void {
  if (kind === 'dot') { ctx.arc(at.x, at.y, 2.5 * lw, 0, Math.PI * 2); return; }
  const w = 2.5 * lw, cx = at.x - lw / 2;
  for (const k of [3.5, 6]) ctx.rect(cx - w / 2, at.y + (over ? -k : k) * lw - lw / 2, w, lw);
}
