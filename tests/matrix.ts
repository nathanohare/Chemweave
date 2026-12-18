// A shared case matrix for tests. A fix that works for the one case in its bug report often breaks
// the case next to it: a label read on the right but not on the left, a ring of carbons but not one
// with a nitrogen, a solid bond but not a dative one, a drawing at 0° but not turned or flipped, a
// panel at 100% but not in Touch Mode or at 250%. Building the cases from these axes makes the
// neighbours cheap to test. The budget helpers check that a reader or layout does a bounded amount of
// work and gives a bounded result, including for many small things at once (#1157, #1159, #1166).
// See docs/developers.md, Rules for changes ("Test the neighbours").
import type { BondDisplay } from '../src/model';

type Axes = Record<string, readonly unknown[]>;
export type Case<A extends Axes> = { [K in keyof A]: A[K][number] };

/** Every combination of the axes' values, in order (the first axis changes slowest). */
export function cases<A extends Axes>(axes: A): Case<A>[] {
  let out: Record<string, unknown>[] = [{}];
  for (const [k, values] of Object.entries(axes)) {
    if (!values.length) throw new Error(`matrix axis "${k}" has no values`);
    out = out.flatMap((c) => values.map((v) => ({ ...c, [k]: v })));
  }
  return out as Case<A>[];
}

/** A short name for a case, for a test title or a failure message: "label=OMe attach=left". */
export function caseName(c: Record<string, unknown>): string {
  return Object.entries(c).map(([k, v]) => `${k}=${typeof v === 'object' && v ? (v as { name?: string }).name ?? JSON.stringify(v) : String(v)}`).join(' ');
}

/** Atom labels that read differently by side or need their own join atom: groups, abbreviations, charged and bracketed labels. */
export const LABELS = ['OH', 'OMe', 'NH2', 'NMe2', 'NO2', 'CO2Et', 'CF3', 'SO2Ph', 'OTf', 'Ph', 'Br', 'N(Me)2', 'NH3+', 'CH2CH3'] as const;

/** The side a label's bond comes in from, as a unit vector from the atom along the bond. */
export const ATTACH = [
  { name: 'right', x: 1, y: 0 },
  { name: 'left', x: -1, y: 0 },
  { name: 'up', x: 0, y: -1 },
  { name: 'down', x: 0, y: 1 },
  { name: 'up-right', x: Math.SQRT1_2, y: -Math.SQRT1_2 },
  { name: 'down-left', x: -Math.SQRT1_2, y: Math.SQRT1_2 },
] as const;

/** How many other bonds the atom has besides the one it is attached by. */
export const PARTNERS = [0, 1, 2, 3] as const;

/** Ring members by element: all carbon, one heteroatom, two of them next to each other and apart, and a metal. */
export const RING_MIXES = [
  { name: 'carbocycle', ring: ['C', 'C', 'C', 'C', 'C', 'C'] },
  { name: 'one N', ring: ['N', 'C', 'C', 'C', 'C', 'C'] },
  { name: 'N next to O', ring: ['N', 'O', 'C', 'C', 'C'] },
  { name: 'N and S apart', ring: ['N', 'C', 'S', 'C', 'C'] },
  { name: 'B and N alternating', ring: ['B', 'N', 'B', 'N', 'B', 'N'] },
  { name: 'with a metal', ring: ['Pd', 'C', 'C', 'C', 'C'] },
] as const;

/** Bond displays that join atoms without the usual valence or draw from one end: the ones a fix for solid bonds forgets. */
export const BOND_DISPLAYS: readonly BondDisplay[] = ['solid', 'dative', 'ionic', 'hydrogen'];

/** Turns, in degrees, and flips: the angles that hit the axes, one that doesn't, and mirrored drawings. */
export const ROTATIONS = [0, 30, 90, 180] as const;
export const FLIPS = ['none', 'horizontal', 'vertical'] as const;

/** Turn and flip a point about the origin: flip first, then turn (counterclockwise on paper, y down). */
export function turn(p: { x: number; y: number }, degrees: number, flip: typeof FLIPS[number] = 'none'): { x: number; y: number } {
  const x = flip === 'horizontal' ? -p.x : p.x, y = flip === 'vertical' ? -p.y : p.y;
  const r = (degrees * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return { x: x * c + y * s, y: -x * s + y * c };
}

/** The interface sizes a panel must fit at: plain, Touch Mode, 250% display scale, and both. */
export const UI_SIZES = [
  { name: '100%', touch: false, scale: 1 },
  { name: 'Touch Mode', touch: true, scale: 1 },
  { name: '250%', touch: false, scale: 2.5 },
  { name: 'Touch Mode at 250%', touch: true, scale: 2.5 },
] as const;

/** `n` small copies of something, made by `make(i)`: the many-small-things case a budget must hold for. */
export function manySmall<T>(n: number, make: (i: number) => T): T[] {
  return Array.from({ length: n }, (_, i) => make(i));
}

/** The size of a result, roughly: string length, byte length, or the length of its JSON. */
export function resultSize(x: unknown): number {
  if (typeof x === 'string') return x.length;
  if (x instanceof Uint8Array || x instanceof ArrayBuffer) return x.byteLength;
  return JSON.stringify(x)?.length ?? 0;
}

/** Counts calls of a method while `fn` runs, then puts the method back. */
export function countCalls<T extends object, K extends keyof T>(obj: T, method: K, fn: () => void): number {
  const was = obj[method] as unknown as (...a: unknown[]) => unknown;
  let n = 0;
  (obj as Record<K, unknown>)[method] = function (this: unknown, ...a: unknown[]) { n++; return was.apply(this, a); };
  try { fn(); } finally { (obj as Record<K, unknown>)[method] = was; }
  return n;
}

export interface Budget {
  /** Most milliseconds the call may take. */
  ms?: number;
  /** Largest result, by resultSize. */
  size?: number;
}

/** Runs `fn` and says how it went against a budget: a list of problems, empty when it kept to it. */
export function overBudget<T>(fn: () => T, budget: Budget): { result: T; ms: number; size: number; problems: string[] } {
  const t = performance.now();
  const result = fn();
  const ms = performance.now() - t, size = resultSize(result);
  const problems: string[] = [];
  if (budget.ms !== undefined && ms > budget.ms) problems.push(`took ${Math.round(ms)} ms (budget ${budget.ms} ms)`);
  if (budget.size !== undefined && size > budget.size) problems.push(`gave a result of size ${size} (budget ${budget.size})`);
  return { result, ms, size, problems };
}

/**
 * Whether work grows about in step with the input: the cost for `big` things is at most
 * `slack` times (big / small) the cost for `small` things. Catches a loop over everything for each
 * thing (n²), which many small instances show and one large one doesn't.
 */
export function scalesLinearly(cost: (n: number) => number, small: number, big: number, slack = 3): { ok: boolean; ratio: number; allowed: number } {
  const a = Math.max(1e-9, cost(small)), b = cost(big);
  const ratio = b / a, allowed = (slack * big) / small;
  return { ok: ratio <= allowed, ratio, allowed };
}
