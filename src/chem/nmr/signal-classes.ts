// Which carbons of a structure may give an NMR signal each although its list of shifts holds them as one row.

import { elementNumber } from '../elements';
import { symmetryClasses } from '../symmetry-classes';
import type { JGraph } from './coupling';

/** The order an aromatic ring's bonds are given, whichever of them are drawn double. */
const AROMATIC = 4;

/**
 * Each atom's class, two carbons of one class always giving one signal. Told apart are a diastereotopic pair (menthol's two
 * isopropyl CH₃, symmetryClasses), and two alike groups on one end of a double bond (a prenyl group's two CH₃) or on an
 * amide's N (DMF's two CH₃), which turn too slowly to be averaged.
 */
export function signalClasses(g: JGraph): number[] {
  const near: { to: number; o: number }[][] = g.atoms.map(() => []);
  for (const b of g.bonds) {
    const o = g.atoms[b.u].arom && g.atoms[b.v].arom ? AROMATIC : b.o;
    near[b.u].push({ to: b.v, o });
    near[b.v].push({ to: b.u, o });
  }
  const bonds = g.bonds.map((b): [number, number, number] => [b.u, b.v, near[b.u].find((x) => x.to === b.v)!.o]);
  const atoms = g.atoms.map((a) => ({ z: elementNumber(a.el) ?? 0, isotope: a.iso ?? 0, impHs: a.h, chg: a.q ?? 0 }));
  const plain = symmetryClasses(atoms, bonds, new Set(), false);
  const alike = (l: number[]): boolean => l.length === 2 && plain[l[0]] === plain[l[1]];
  // (the two sides of a double bond's far end differ: two groups not alike, a group and a hydrogen, or a group on N and its lone pair)
  const sided = (x: number, far: number): boolean => {
    const on = near[far].filter((n) => n.to !== x), a = g.atoms[far];
    if (on.some((n) => n.o !== 1)) return false;
    return a.el === 'N' ? on.length === 1 && a.h === 0 : a.el === 'C' && (on.length === 2 ? !alike(on.map((n) => n.to)) : on.length === 1 && a.h === 1);
  };
  const twins = g.atoms.flatMap((a, x) => {
    const double = near[x].find((n) => n.o === 2);
    if (a.el === 'C' && near[x].length === 3 && double) {
      const two = near[x].filter((n) => n !== double).map((n) => n.to);
      return alike(two) && sided(x, double.to) ? [two[1]] : [];
    }
    if (a.el !== 'N' || a.arom || near[x].length !== 3 || near[x].some((n) => n.o !== 1)) return [];
    return near[x].flatMap(({ to }) => {
      const two = near[x].map((n) => n.to).filter((n) => n !== to);
      return alike(two) && g.atoms[to].el === 'C' && near[to].some((n) => n.o === 2 && /^(?:O|S|Se)$/.test(g.atoms[n.to].el)) ? [two[1]] : [];
    });
  });
  const marked = new Set(twins);
  return symmetryClasses(atoms.map((a, i) => ({ ...a, twin: marked.has(i) })), bonds, new Set(g.atoms.flatMap((a, i) => (a.legacy ? [i] : []))));
}
