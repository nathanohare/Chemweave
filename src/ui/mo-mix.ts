// Whether 2s–2p mixing changes anything in a molecular orbital diagram: what decides if its π Below σ
// check box is there to use (the dialog and the controls beside the drawing).

import { MO_ATOMS, fromAtoms } from '../design/mo';

/** Whether the diagram of two atoms has another order of its orbitals with 2s–2p mixing than without it: not with a single orbital on a side, nor for LiF or a noble gas beside another atom. */
export function mixingMatters(left: string, right: string): boolean {
  const A = MO_ATOMS.find((a) => a.id === left), B = MO_ATOMS.find((a) => a.id === right);
  if (!A || !B || A.orbital || B.orbital || A.orbitals.length < 2 || B.orbitals.length < 2) return false;
  const levels = (mixing: boolean) => JSON.stringify(fromAtoms(left, right, undefined, mixing)?.levels);
  return levels(true) !== levels(false);
}
