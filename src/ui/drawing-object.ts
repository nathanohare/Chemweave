// Inspect Element over a drawing: what one atom, bond, text, arrow or shape is, in the words the
// card shows (its name, what it shows, its stored values and where to find it in the code).

import type { Doc } from '../model';
import { SYMBOLS } from '../chem/elements';
import type { DrawingObject } from './ui-inspector';

export type DrawingKind = 'atom' | 'bond' | 'caption' | 'arrow' | 'shape';
export type ScreenBox = DrawingObject['box'];

const NAMES: Record<DrawingKind, string> = { atom: 'Atom', bond: 'Bond', caption: 'Text', arrow: 'Arrow', shape: 'Shape' };

/** A bond's order in words (ChemDraw's and IUPAC's names: 1.5 is aromatic, 0.5 a partial bond). */
const ORDERS: Record<string, string> = { 0: 'zero-order', 0.5: 'partial', 1: 'single', 1.5: 'aromatic', 2: 'double', 2.5: 'two-and-a-half', 3: 'triple', 4: 'quadruple' };
/** How a bond is drawn, where that is not a plain line. */
const DISPLAYS: Record<string, string> = { wedge: 'Wedge', hashWedge: 'Hashed wedge', hash: 'Hashed', bold: 'Bold', dash: 'Dashed', wavy: 'Wavy', dative: 'Dative', hollowWedge: 'Hollow wedge', wavyWedge: 'Wavy wedge', hydrogen: 'Hydrogen', ionic: 'Ionic' };
/** A shape's kind in words. */
const SHAPES: Record<string, string> = { line: 'Line', rect: 'Rectangle', oval: 'Oval', symbol: 'Symbol', bracket: 'Bracket', picture: 'Picture', table: 'Table', geo: 'Shape', ring: 'Ring fill' };

/** "Double bond", "Hashed wedge bond (single)", "Aromatic bond". */
export function bondLabel(order: number, display: string): string {
  const o = ORDERS[String(order)] ?? `order ${order}`;
  if (order === 2 && display === 'wavy') return 'Double (Either) bond';
  const d = DISPLAYS[display];
  if (!d) return `${o[0].toUpperCase()}${o.slice(1)} bond`;
  return order === 1 ? `${d} bond` : `${d} bond (${o})`;
}

/** Up to 40 characters, with "…" when cut. */
const cut = (t: string, n = 40): string => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** A stored value for the card: numbers to 0.01, a point as "x, y", short text; null to leave it out. */
function fieldText(v: unknown): string | null {
  const r = (n: number): string => String(Math.round(n * 100) / 100);
  if (typeof v === 'number') return r(v);
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'string') return v.length <= 40 ? v : null;
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const p = v as { x?: unknown; y?: unknown };
    if (typeof p.x === 'number' && typeof p.y === 'number' && Object.keys(v).length === 2) return `${r(p.x)}, ${r(p.y)}`;
  }
  return null;
}

/**
 * The card's account of one thing in `doc`, or null when it isn't there. `box` is where it is on
 * the screen; `cdxml` gives it alone as a CDXML file; `refresh` finds it again (after a pan, a zoom
 * or an edit), or null once it is gone.
 */
export function drawingObject(doc: Doc, kind: DrawingKind, id: number, box: ScreenBox, cdxml: () => string, refresh: () => DrawingObject | null): DrawingObject | null {
  const store = { atom: doc.atoms, bond: doc.bonds, caption: doc.captions, arrow: doc.arrows, shape: doc.shapes }[kind] as Map<number, object>;
  const o = store.get(id) as Record<string, unknown> | undefined;
  if (!o) return null;
  const fields: [string, string][] = [['ID', String(id)]];
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === null || k === 'id') continue;
    const t = fieldText(v);
    if (t !== null) fields.push([k, t]);
    if (fields.length >= 17) break;
  }
  let label = '';
  if (kind === 'atom') label = (o.label as string | null) || (SYMBOLS[o.z as number] ?? '');
  else if (kind === 'bond') label = bondLabel(o.order as number, o.display as string);
  else if (kind === 'caption') label = cut(((o.runs as { text?: string }[] | undefined) ?? []).map((r) => r.text ?? '').join('').replace(/\s+/g, ' ').trim());
  else if (kind === 'shape') label = SHAPES[o.kind as string] ?? String(o.kind);
  return {
    key: `${kind}:${id}`,
    name: NAMES[kind],
    label,
    box,
    fields,
    code: `doc.${kind === 'caption' ? 'captions' : `${kind}s`}.get(${id})`,
    cdxml,
    refresh,
  };
}
