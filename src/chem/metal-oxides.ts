// Neutral oxides of the metals typed as a formula on their own (Mn2O7, Ta2O5, Bi2O3, Fe3O4), and the
// oxyhalides with two oxygens or more (CrO2Cl2). The label reader's own chain, each atom bonded to the
// one before it, puts every oxygen on the last metal with a bond to spare, which the valence rule fills
// with hydrogens the formula doesn't have.

import { GROUP_LIKE, elementNumber, hasImplicitH, isMetal, tablePosition } from './elements';
import type { MiniAtom, MiniBond, MiniGraph } from './labels';

/** The most metals whose oxides are drawn: M2O7, M3O4 and M3O8. */
const MOST_METALS = 3;
/** Metals whose MO2 is a peroxide (Greenwood and Earnshaw, 2nd ed., chapters 5 and 29). */
const PEROXIDES: ReadonlySet<string> = new Set(['Mg', 'Ca', 'Sr', 'Ba', 'Zn', 'Cd']);
/** The metalloids whose oxides and sulfides are read as the metals' are, B2O3 and As2S3. */
const METALLOIDS: ReadonlySet<number> = new Set([5, 33, 51]);
/** Groups 8 to 12, by the highest state of their simple oxides: RuO4 and OsO4, IrO2, PtO2, Au2O3, HgO. */
const LATE = [8, 4, 4, 3, 2];

/**
 * The highest oxidation state an element's neutral oxide is read with: the group number for groups 2 to 7
 * (CrO3, Mn2O7), that less 10 in the p-block (Bi2O5), 4 for a lanthanide or thorium (CeO2) and 6 for the later
 * actinides (UO3). Iron's is 3, as a neutral FeO4 is a ferrate without its charge, not an oxide. (N. N. Greenwood
 * and A. Earnshaw, Chemistry of the Elements, 2nd ed., 1997, each group's section on its oxides.)
 */
function highestState(z: number): number {
  const p = tablePosition(z);
  if (!p) return 0;
  if (z === 26) return 3;
  if (p.row > 7) return z <= 71 || z === 90 ? 4 : 6;
  if (p.col < 8) return p.col;
  return p.col < 13 ? LATE[p.col - 8] : p.col - 10;
}

/**
 * The structure of a neutral oxide, sulfide or selenide of one metal, or of its dioxyhalide, with no hydrogens. Two or
 * three metals are joined by bridging oxygens and the rest are oxo: O3Mn–O–MnO3, O=Ta(=O)–O–Ta(=O)=O, O=Fe–O–Fe–O–Fe=O
 * (iron(II) between two iron(III)), as V2O5 and Al2O3 are drawn. Solids drawn so stand for their formula unit.
 *
 * Null for an oxide of more metals than are drawn (V6O13), or of a p-block metal in a state between its two
 * (Sn2O3): left unread, with a warning, not given hydrogens.
 * Undefined for any other text, and for a count of oxygens no neutral oxide has: WO4 and Cr2O7 are ions
 * whose charge is missing. MgO2, CaO2, SrO2, BaO2, ZnO2 and CdO2 are peroxides, the metal ion and O2 2−.
 */
export function metalOxide(label: string): MiniGraph | null | undefined {
  const m = /^([A-Z][a-z]?)(\d{0,3})(O|Se|S)(\d{0,3})(?:(F|Cl|Br|I)(\d?))?$/.exec(label.trim());
  if (!m || GROUP_LIKE.has(m[1])) return undefined;
  const z = elementNumber(m[1]), other = elementNumber(m[3]);
  if (!z || !other || !(isMetal(z) || METALLOIDS.has(z)) || tablePosition(z)?.col === 1) return undefined;
  if ([m[2], m[4], m[6]].some((n) => n?.startsWith('0'))) return undefined;
  const count = (n: string | undefined) => (n ? Number(n) : 1);
  const metals = count(m[2]), oxygens = count(m[4]), halogen = m[5] ? elementNumber(m[5]) : undefined;
  const halogens = halogen ? count(m[6]) : 0;
  // (one oxygen and its halogens, VOCl3, POCl3, are read right as they are, and CuOCl may be a hypochlorite)
  if (halogen && (metals !== 1 || oxygens < 2)) return undefined;
  if (metals === 1 && !halogen && oxygens === 2 && other === 8 && PEROXIDES.has(m[1])) {
    const ion = (el: number, charge: number): MiniAtom => ({ z: el, charge, aromatic: false, dummy: false, hCount: 0 });
    return { atoms: [ion(z, 2), ion(8, -1), ion(8, -1)], bonds: [{ a: 1, b: 2, order: 1 }] };
  }
  // (nor two oxygens on one metal: TiO2 and MnO2 are read O=M=O already)
  if (metals === 1 && !halogen && oxygens < 3) return undefined;
  if (metals > MOST_METALS) return isMetal(z) && oxygens > 1 ? null : undefined;

  const atom = (el: number): MiniAtom => ({ z: el, charge: 0, aromatic: false, dummy: false, hCount: 0 });
  const atoms: MiniAtom[] = Array.from({ length: metals }, () => atom(z)), bonds: MiniBond[] = [];
  const state = atoms.map(() => 0);
  const join = (el: number, to: number[], order: number) => {
    atoms.push(atom(el));
    for (const i of to) { bonds.push({ a: i, b: atoms.length - 1, order }); state[i] += order; }
  };
  const place = tablePosition(z)!;
  // (the f-block's elements are all read as group 3's: its places in the table run on under the other groups)
  const group = place.row > 7 ? 3 : place.col;
  if (group === 14 && metals === 3 && oxygens === 4) {
    // (red lead: lead(IV) with an oxygen pair to each lead(II), as neither has a state between them)
    for (const end of [0, 0, 2, 2]) join(other, [1, end], 1);
  } else {
    for (let i = 1; i < metals; i++) join(other, [i - 1, i], 1);
    let oxo = oxygens - (metals - 1);
    if (oxo < 0) return undefined;
    // (V2O4 has two bridges, so both metals are the same, and Pb2O3 too, lead(II) and lead(IV); but not
    // Sb2O4, antimony(III) and antimony(V))
    if (metals === 2 && oxo > 0 && (group === 14 ? !(oxo % 2) : oxo % 2 && group !== 15)) { join(other, [0, 1], 1); oxo--; }
    // (Fe3O4 has its two on the ends)
    const order = [0, metals - 1, 1].slice(0, metals);
    for (let i = 0; i < oxo; i++) join(other, [order[i % metals]], 2);
  }
  for (let i = 0; i < halogens; i++) join(halogen!, [0], 1);
  // (MnO3 is manganate with its charge missing)
  if (!state.every((s) => s <= highestState(z)) || (z === 25 && metals === 1)) return undefined;
  // (a p-block element's states go by twos: tin is 2 or 4, bismuth 3 or 5; one drawn between would take a hydrogen)
  // (but not lead's or thallium's in Pb2O, whose valence the molfile writer states)
  if (group > 12 && state.some((s) => (s - group) % 2) && (oxygens > 1 || hasImplicitH(z))) return metals > 1 && oxygens > 1 ? null : undefined;
  return { atoms, bonds };
}
