// The measured preference of a cyclohexane with one group on it, to set beside calculated conformers:
// small groups' A-values are a few tenths of a kcal/mol, less than a force field, xTB or the 3-D engine
// can be relied on for, so the published measurement (chair-energy.ts, with its source) is what to go by.

import type { Model3d } from './model3d-build';
import { A_VALUES, cite, percent, shareOf } from './chair-energy';
import { minOf } from '../io/min-max';
import { groupKey, neighbours, norm180, ringThrough, torsion } from './newman';
import { fromKcal, type EnergyUnit } from '../energy-unit';

export interface MeasuredChair {
  /** kcal/mol, equatorial favored: the published A-value, and the spread of published ones. */
  a: number;
  range?: [number, number];
  protic?: number;
  source: string;
  /** The same difference among the model's own conformers (lowest axial above lowest equatorial), when it has both. */
  calculated: number | null;
}

/** Is the group on ring atom `i` axial? Its bond is nearer the ring's axis than its plane. */
function axial(xyz: number[], ring: number[], i: number, sub: number): boolean {
  const p = (k: number) => [xyz[3 * k], xyz[3 * k + 1], xyz[3 * k + 2]];
  const c = [0, 1, 2].map((t) => ring.reduce((s, k) => s + p(k)[t], 0) / 6);
  // (the ring's normal: the sum of the cross products round it)
  const n = [0, 0, 0];
  ring.forEach((k, j) => {
    const a = p(k).map((v, t) => v - c[t]), b = p(ring[(j + 1) % 6]).map((v, t) => v - c[t]);
    n[0] += a[1] * b[2] - a[2] * b[1]; n[1] += a[2] * b[0] - a[0] * b[2]; n[2] += a[0] * b[1] - a[1] * b[0];
  });
  const v = p(sub).map((w, t) => w - p(i)[t]);
  return Math.abs(v[0] * n[0] + v[1] * n[1] + v[2] * n[2]) / (Math.hypot(...v) * Math.hypot(...n) || 1) > 0.65;
}

/** Whether the ring is a chair (its torsions alternate in sign and none is flat), not a twist-boat. */
function isChair(xyz: number[], ring: number[]): boolean {
  const t = ring.map((_, i) => norm180(torsion(xyz, ring[i], ring[(i + 1) % 6], ring[(i + 2) % 6], ring[(i + 3) % 6])));
  return t.every((v, i) => Math.abs(v) > 30 && Math.sign(v) === -Math.sign(t[(i + 1) % 6]));
}

/** What has been measured for this molecule's two chairs, or null: only for cyclohexane with one group, whose A-value is published. */
export function measuredChair(m: Model3d): MeasuredChair | null {
  const nb = neighbours(m);
  const heavy = (i: number) => nb[i].filter((x) => m.atoms[x.atom].z !== 1);
  for (let i = 0; i < m.atoms.length; i++) {
    if (m.atoms[i].z !== 6 || heavy(i).length !== 3 || nb[i].length !== 4) continue;
    for (const sub of heavy(i)) {
      const two = heavy(i).filter((x) => x !== sub);
      const ring = ringThrough(m, i, two[0].atom, nb);
      if (ring?.length !== 6 || !ring.includes(two[1].atom)) continue;
      // cyclohexane itself, but for this one group
      if (!ring.every((k) => m.atoms[k].z === 6 && !m.atoms[k].charge && !m.atoms[k].radical && nb[k].length === 4 && (k === i || heavy(k).length === 2))) continue;
      // (nothing else drawn beside it, and no isotope: an A-value of a deuterated ring is another one)
      if (m.atoms.some((a) => a.mass)) return null;
      const seen = new Set([i]), stack = [i];
      while (stack.length) for (const x of nb[stack.pop()!]) if (!seen.has(x.atom)) { seen.add(x.atom); stack.push(x.atom); }
      if (seen.size !== m.atoms.length) return null;
      const key = groupKey(m, sub.atom, i, nb);
      if (!Object.prototype.hasOwnProperty.call(A_VALUES, key)) continue;
      const v = A_VALUES[key];
      const least = (ax: boolean) => minOf(m.conformers.filter((c) => typeof c.energy === 'number' && Number.isFinite(c.energy) && isChair(c.xyz, ring) && axial(c.xyz, ring, i, sub.atom) === ax).map((c) => c.energy!));
      const d = least(true) - least(false);
      return { a: v.a, ...(v.range ? { range: v.range } : {}), ...(v.protic !== undefined ? { protic: v.protic } : {}), source: cite(v.src), calculated: Number.isFinite(d) ? d : null };
    }
  }
  return null;
}

/** The measured value in one line, and beside it what these conformers say. `method`: what they were calculated with. */
export function measuredText(v: MeasuredChair, unit: EnergyUnit, method: string): string {
  const e = (kcal: number) => `${fromKcal(Math.abs(kcal), unit).toFixed(2)} ${unit}`;
  const share = shareOf(v.a);
  const said = v.calculated === null ? '' : ` Calculated (${method}): ${v.calculated < 0 ? 'axial' : 'equatorial'} favored by ${e(v.calculated)}.${v.calculated < 0 ? ' Go by the measured value.' : ''}`;
  return `Measured: equatorial favored by ${e(v.a)} (${percent(share)} equatorial at 25 °C).${said}`;
}

/** Where the measured value is from, for its tip. */
export function measuredSource(v: MeasuredChair, unit: EnergyUnit, method: string): string {
  const e = (kcal: number) => fromKcal(kcal, unit).toFixed(2);
  return `A-value from ${v.source}${v.range ? ` Published values run from ${e(v.range[0])} to ${e(v.range[1])} ${unit}.` : ''}${v.protic !== undefined ? ` In solvents that hydrogen-bond: ${e(v.protic)} ${unit}.` : ''} It is a free energy in solution. The calculated value is an energy, ${/ALPB/.test(method) ? 'with a model of the solvent' : 'without solvent'}.`;
}
