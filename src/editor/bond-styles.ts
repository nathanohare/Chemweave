// The bond styles offered for each bond order (Bond Properties' Style list), and whether a bond's
// style is one of them: a bond given an order whose list hasn't its style goes back to plain.

import type { Bond } from '../model';

type Opt<T> = [T, string];
export const BOND_STYLES: Opt<Bond['display']>[] = [['solid', 'Plain'], ['wedge', 'Wedge'], ['hashWedge', 'Hashed wedge'], ['hollowWedge', 'Hollow wedge'], ['wavyWedge', 'Wavy wedge'], ['hash', 'Hashed'], ['bold', 'Bold'], ['dash', 'Dashed'], ['wavy', 'Wavy'], ['dative', 'Dative (arrow to the acceptor)'], ['hydrogen', 'Hydrogen bond (dotted, from the H)'], ['ionic', 'Ionic (dashed, from the + end)']];
/** A double bond's styles: wavy is the crossed (either E or Z) double bond. */
export const DOUBLE_STYLES: Opt<Bond['display']>[] = [['solid', 'Plain'], ['bold', 'Bold'], ['dash', 'Dashed'], ['wavy', 'Crossed (E or Z)'], ['wedge', 'Wedge'], ['hashWedge', 'Hashed wedge']];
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
