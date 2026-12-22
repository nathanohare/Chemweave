// The bond styles offered for each bond order (Bond Properties' Style list), and whether a bond's
// style is one of them: a bond given an order whose list hasn't its style goes back to plain.

import { line2Fits, type Bond, type Doc } from '../model';

type Opt<T> = [T, string];
export const BOND_STYLES: Opt<Bond['display']>[] = [['solid', 'Plain'], ['wedge', 'Wedge'], ['hashWedge', 'Hashed wedge'], ['hollowWedge', 'Hollow wedge'], ['wavyWedge', 'Wavy wedge'], ['hash', 'Hashed'], ['bold', 'Bold'], ['dash', 'Dashed'], ['wavy', 'Wavy'], ['dative', 'Dative (arrow to the acceptor)'], ['hydrogen', 'Hydrogen bond (dotted, from the H)'], ['ionic', 'Ionic (dashed, from the + end)']];
/** A double bond's styles: wavy is the crossed double bond, named Double (Either) in the menus (E or Z not given). */
export const DOUBLE_STYLES: Opt<Bond['display']>[] = [['solid', 'Plain'], ['bold', 'Bold'], ['dash', 'Dashed'], ['wavy', 'Double (Either)'], ['wedge', 'Wedge'], ['hashWedge', 'Hashed wedge']];
/** Triple, aromatic and quadruple bonds: no hollow or wavy wedge, and no dative, hydrogen or ionic bond (each a single bond). */
const MULTIPLE_STYLES = BOND_STYLES.filter(([v]) => !['hollowWedge', 'wavyWedge', 'hydrogen', 'ionic', 'dative'].includes(v));

/** The styles a bond of this order can be drawn in. */
export function bondStylesFor(order: number): Opt<Bond['display']>[] {
  return order === 2 ? DOUBLE_STYLES : order === 1 || order === 0.5 ? BOND_STYLES : MULTIPLE_STYLES;
}

/** Is this style one a bond of this order can be drawn in? */
export function displayFitsOrder(order: number, display: Bond['display']): boolean {
  return bondStylesFor(order).some(([v]) => v === display);
}

/**
 * The style a bond takes with a new order: its own where the order offers it, else plain (dashed
 * for a partial bond, as a partial bond is drawn until another style is chosen).
 */
export function displayForOrder(order: number, display: Bond['display']): Bond['display'] {
  if (order === 0.5 && display === 'solid') return 'dash';
  return displayFitsOrder(order, display) ? display : order === 0.5 ? 'dash' : 'solid';
}

/**
 * A second line drawn dashed, bold or hashed (Bond.line2) is a double bond's, a dashed third line a triple bond's: a bond changed to
 * another order loses it, so it doesn't come back when the bond is made double again. Call inside
 * the edit that changed the order.
 */
export function dropSecondLine(doc: Doc, id: number): void {
  const b = doc.bonds.get(id);
  if (b?.line2 && !line2Fits(b.order, b.line2)) doc.updateBond(id, { line2: undefined });
}
