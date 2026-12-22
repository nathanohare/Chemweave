// The sample chart of Newman and Torsion Settings: butane's C2-C3 torsion, as round numbers that show
// the look of a chart, not a calculation's answer. The curve passes through the energies written under it.

import type { Extremum, Profile } from './torsion-profile';

/** The sample's curve and its minima and maxima: syn, gauche, eclipsed and anti (kcal/mol). */
export function sampleButane(xtb: boolean): { profile: Profile; extrema: Extremum[] } {
  const [syn, gauche, eclipsed] = xtb ? [4.6, 0.7, 3.4] : [4.9, 0.9, 3.6];
  // (a0 + a1 cos φ + a2 cos 2φ + a3 cos 3φ through 0, 60, 120 and 180°, with 0 at 180°)
  const a3 = (syn - 2 * (gauche - eclipsed)) / 6, a1 = syn / 2 - a3, a0 = (syn + 2 * (gauche + eclipsed)) / 6, a2 = syn / 2 - a0;
  return {
    profile: { a0, a: [a1, a2, a3], b: [0, 0, 0] },
    extrema: [
      { phi: 0, energy: syn, kind: 'max' }, { phi: 60, energy: gauche, kind: 'min' }, { phi: 120, energy: eclipsed, kind: 'max' },
      { phi: 180, energy: 0, kind: 'min' }, { phi: 240, energy: eclipsed, kind: 'max' }, { phi: 300, energy: gauche, kind: 'min' },
    ],
  };
}
