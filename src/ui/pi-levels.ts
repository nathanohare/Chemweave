// The energy levels of a π system as a small diagram in the Style panel: a line for each orbital at its
// height, arrows for its electrons, and a click shows that orbital's lobes on the structure.

import { energyText, type HuckelResult } from '../chem/huckel';
import { radioGroup } from './radio-keys';

/** Systems with more orbitals than this are picked from the list alone: their lines would run together. */
export const MOST_LEVELS = 24;
const LINE = 11, WIDE = 26;

const SUB = '₀₁₂₃₄₅₆₇₈₉';
/** "ψ₃": the orbital's name, numbered from 1 for the lowest. */
export const psi = (level: number): string => 'ψ' + [...String(level + 1)].map((d) => SUB[Number(d)]).join('');

/** What an orbital is to the electrons: "HOMO", "LUMO", "SOMO" or nothing. */
export function frontier(r: HuckelResult, k: number): string {
  // (below an orbital with one electron, a full one isn't the highest that holds any)
  return r.somo.includes(k) ? 'SOMO' : !r.somo.length && r.homo.includes(k) ? 'HOMO' : r.lumo.includes(k) ? 'LUMO' : '';
}

/** "ψ₂ (HOMO)", for the list of levels. */
export function levelTitle(r: HuckelResult, k: number): string {
  const f = frontier(r, k);
  return f ? `${psi(k)} (${f})` : psi(k);
}

/** An orbital in one line, for tips: "ψ₂ (HOMO): α + 0.62β". */
export function levelName(r: HuckelResult, k: number): string {
  return `${levelTitle(r, k)}: ${energyText(r.orbitals[k].x)}`;
}

/**
 * How far down the diagram each orbital's line goes: by its energy, pushed apart where two would touch.
 * `tall`: the height of the whole.
 */
export function levelHeights(r: HuckelResult, tall: number): number[] {
  const sets = [...new Set(r.orbitals.map((o) => o.set[0]))].map((k) => r.orbitals[k]);
  const hi = sets[0].x, lo = sets[sets.length - 1].x, room = tall - LINE;
  // (highest energy at the top: the last set first)
  const y = sets.map((o) => (hi - lo < 1e-9 ? room / 2 : ((o.x - lo) / (hi - lo)) * room)).reverse();
  for (let i = 1; i < y.length; i++) y[i] = Math.max(y[i], y[i - 1] + LINE);
  const over = y[y.length - 1] - room;
  if (over > 0) { y[y.length - 1] = room; for (let i = y.length - 2; i >= 0; i--) y[i] = Math.min(y[i], y[i + 1] - LINE); }
  const at = new Map(sets.map((o, i) => [o.set[0], y[sets.length - 1 - i]]));
  return r.orbitals.map((o) => at.get(o.set[0])!);
}

/** The diagram, with `level` pressed (−1: none of them). */
export function levelDiagram(r: HuckelResult, level: number, pick: (level: number) => void): HTMLElement {
  const box = document.createElement('div');
  box.className = 'pi-levels';
  box.setAttribute('role', 'radiogroup');
  box.setAttribute('aria-label', 'Energy levels');
  const sets = new Set(r.orbitals.map((o) => o.set[0])).size, tall = Math.max(72, Math.min(120, sets * 16), sets * LINE);
  box.style.height = `${tall}px`;
  const y = levelHeights(r, tall);
  // (the highest first, as they are read down the diagram)
  for (let k = r.orbitals.length - 1; k >= 0; k--) {
    const o = r.orbitals[k], b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(k === level));
    const name = `${levelName(r, k)}, ${o.occupancy === 1 ? '1 electron' : `${o.occupancy} electrons`}`;
    b.title = name;
    b.setAttribute('aria-label', name);
    b.style.top = `${y[k]}px`;
    b.style.left = `calc(50% + ${(o.set.indexOf(k) - o.set.length / 2) * (WIDE + 4) + 2}px)`;
    const arrow = (x: number, up: boolean) => `<path d="M${x} ${up ? 9.5 : 1.5}V${up ? 1.5 : 9.5}M${x - 1.8} ${up ? 3.6 : 7.4}L${x} ${up ? 1.5 : 9.5}L${x + 1.8} ${up ? 3.6 : 7.4}"/>`;
    b.innerHTML = `<svg viewBox="0 0 ${WIDE} ${LINE}" width="${WIDE}" height="${LINE}" aria-hidden="true"><path class="pi-line" d="M1 5.5H${WIDE - 1}"/>${o.occupancy ? arrow(o.occupancy === 2 ? 10 : 13, true) : ''}${o.occupancy === 2 ? arrow(16, false) : ''}</svg>`;
    b.addEventListener('click', () => pick(k));
    box.append(b);
    const f = k === o.set[o.set.length - 1] ? frontier(r, k) : '';
    if (!f) continue;
    const t = document.createElement('span');
    t.textContent = f;
    t.style.top = `${y[k]}px`;
    t.style.left = `calc(50% + ${(o.set.length / 2) * (WIDE + 4) + 4}px)`;
    box.append(t);
  }
  radioGroup(box);
  return box;
}
