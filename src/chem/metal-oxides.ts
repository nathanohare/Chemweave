// Neutral oxides of the metals typed as a formula on their own (Mn2O7, Ta2O5, Bi2O3, Fe3O4), and the
// oxyhalides with two oxygens or more (CrO2Cl2), with the sulfides, selenides and tellurides like them (CdSe, TiS3). The label reader's own chain, each atom bonded to the
// one before it, puts every oxygen on the last metal with a bond to spare, which the valence rule fills
// with hydrogens the formula doesn't have.

import { SYMBOLS, elementNumber, hasImplicitH, isMetal, tablePosition } from './elements';
import type { MiniAtom, MiniBond, MiniGraph } from './labels';

/** The most metals whose oxides are drawn: M2O7, M3O4 and M3O8. */
const MOST_METALS = 3;
/** Metals whose MO2 is a peroxide (Greenwood and Earnshaw, 2nd ed., chapters 5 and 29). */
const PEROXIDES: ReadonlySet<string> = new Set(['Mg', 'Ca', 'Sr', 'Ba', 'Zn', 'Cd']);
/** Metals whose MS2 and MSe2 are the metal(II) and a disulfide or diselenide, as in pyrite and marcasite (the same, chapter 15). */
const PYRITES: ReadonlySet<string> = new Set(['Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Ru', 'Os']);
/** The metalloids whose oxides and sulfides are read as the metals' are, B2O3, SiS2, GeSe2 and As2S3. */
const METALLOIDS: ReadonlySet<number> = new Set([5, 14, 32, 33, 51]);
/**
 * The highest oxidation state each metal is known in, for a charge a label's oxygens can
 * have (N. N. Greenwood and A. Earnshaw, Chemistry of the Elements, 2nd ed., 1997, the table of oxidation
 * states in each group's chapter). A metal of groups 1 and 2 has only its
 * oxide's; left out.
 */
export const HIGHEST_STATE: Record<string, number> = {
  Al: 3, Ga: 3, In: 3, Tl: 3, Sn: 4, Pb: 4, Bi: 5,
  Sc: 3, Ti: 4, V: 5, Cr: 6, Mn: 7, Fe: 6, Co: 5, Ni: 4, Cu: 4, Zn: 2,
  Y: 3, Zr: 4, Nb: 5, Mo: 6, Tc: 7, Ru: 8, Rh: 6, Pd: 4, Ag: 3, Cd: 2,
  La: 3, Hf: 4, Ta: 5, W: 6, Re: 7, Os: 8, Ir: 9, Pt: 6, Au: 5, Hg: 2, Ce: 4, Th: 4, Pa: 5, U: 6, Pu: 7,
};
/** Metals whose symbol is read as a group in other formulas: acetyl, propyl and naphthyl (NICKNAMES). */
const GROUPS_TOO: ReadonlySet<string> = new Set(['Ac', 'Pr', 'Np']);
/** Groups 8 to 12, by the highest state of their simple oxides: RuO4 and OsO4, IrO2, PtO2, Au2O3, HgO. */
const LATE = [8, 4, 4, 3, 2];

/**
 * The highest oxidation state an element's neutral oxide is read with: the group number for groups 2 to 7
 * (CrO3, Mn2O7), that less 10 in the p-block (Bi2O5), 4 for a lanthanide or thorium (CeO2), 3 for actinium and 6 for
 * the later actinides (UO3). Iron's is 3, as a neutral FeO4 is a ferrate without its charge, not an oxide. (N. N. Greenwood
 * and A. Earnshaw, Chemistry of the Elements, 2nd ed., 1997, each group's section on its oxides.)
 */
function highestState(z: number): number {
  const p = tablePosition(z);
  if (!p) return 0;
  if (z === 26 || z === 89) return 3;
  if (p.row > 7) return z <= 71 || z === 90 ? 4 : 6;
  if (p.col < 8) return p.col;
  return p.col < 13 ? LATE[p.col - 8] : p.col - 10;
}

/**
 * The structure of a neutral oxide, sulfide, selenide or telluride of one metal, or of its dioxyhalide, with no hydrogens. Two or
 * three metals are joined by bridging oxygens and the rest are oxo: O3Mn–O–MnO3, O=Ta(=O)–O–Ta(=O)=O, O=Fe–O–Fe–O–Fe=O
 * (iron(II) between two iron(III)), as V2O5 and Al2O3 are drawn. Solids drawn so stand for their formula unit.
 *
 * Null for an oxide of more metals than are drawn (V6O13), or of a p-block metal in a state between its two
 * (Sn2O3): left unread, with a warning, not given hydrogens.
 * Undefined for any other text, and for a count of oxygens no neutral oxide has: WO4 and Cr2O7 are ions
 * whose charge is missing. MgO2, CaO2, SrO2, BaO2, ZnO2 and CdO2 are peroxides, the metal ion and O2 2−, and so are Li2O2
 * and the other alkali metals'. A pair of sulfurs joined to each other is drawn in FeS2 (pyrite), TiS3 and NbS3 (one S2 2−
 * and one S2−) and VS4 (two S2 2−), and in the selenides and tellurides like them.
 */
export function metalOxide(label: string): MiniGraph | null | undefined {
  const m = /^([A-Z][a-z]?)(\d{0,3})(O|Se|S|Te)(\d{0,3})(?:(F|Cl|Br|I)(\d?))?$/.exec(label.trim());
  if (!m) return undefined;
  const z = elementNumber(m[1]), other = elementNumber(m[3]);
  if (!z || !other || !(isMetal(z) || METALLOIDS.has(z)) ) return undefined;
  if ([m[2], m[4], m[6]].some((n) => n?.startsWith('0'))) return undefined;
  const count = (n: string | undefined) => (n ? Number(n) : 1);
  const metals = count(m[2]), oxygens = count(m[4]), halogen = m[5] ? elementNumber(m[5]) : undefined;
  const halogens = halogen ? count(m[6]) : 0;
  // (Pr2O is dipropyl ether, Ac2O2 diacetyl peroxide and Pr2S3 dipropyl trisulfide, but Pr2O3, PrO2, NpO2 and Np2O5,
  // with more oxygens than metals, are only the metals')
  const word = GROUPS_TOO.has(m[1]);
  // (NpO2Cl2 is neptunyl's chloride; Ac2S3 and Np2S3 the metals' sulfides, as Ac2O3 is)
  if (word && !(m[1] === 'Np' && halogen && other === 8 && oxygens === 2) && !(m[1] !== 'Pr' && !halogen && other === 16 && metals === 2 && oxygens === 3)
    && (halogen || other !== 8 || oxygens <= metals)) return undefined;
  // (one oxygen and its halogens, VOCl3, POCl3, are read right as they are, and CuOCl may be a hypochlorite)
  if (halogen && (metals !== 1 || oxygens < 2)) return undefined;
  const ion = (el: number, charge: number): MiniAtom => ({ z: el, charge, aromatic: false, dummy: false, hCount: 0 });
  if (tablePosition(z)?.col === 1) {
    // (Li2O2, K2O2, Na2S2; K2O and the rest are read as salts)
    if (metals !== 2 || oxygens !== 2 || halogen) return undefined;
    return { atoms: [ion(z, 1), ion(z, 1), ion(other, -1), ion(other, -1)], bonds: [{ a: 2, b: 3, order: 1 }] };
  }
  if (metals === 1 && !halogen && oxygens === 2 && other === 8 && PEROXIDES.has(m[1])) {
    return { atoms: [ion(z, 2), ion(8, -1), ion(8, -1)], bonds: [{ a: 1, b: 2, order: 1 }] };
  }
  // (nor two oxygens or sulfurs on one metal: TiO2, MnO2 and MoS2 are read O=M=O already, but not CdSe, MoSe2 or
  // GaS, whose metal has a bond to spare)
  const pyrite = PYRITES.has(m[1]) && oxygens === 2 && (other === 16 || other === 34);
  // (a tin, germanium or silicon with one, SnO, GeO or SiS, is the element(II), which would be given two hydrogens)
  const divalent = (z === 14 || z === 32 || z === 50) && oxygens === 1, low = oxygens === 1 && (tablePosition(z)?.col === 13 || z === 83) && z !== 5;
  if (metals === 1 && !halogen && oxygens < 3 && (other === 8 || (other === 16 && tablePosition(z)?.col !== 13)) && !pyrite && !divalent && !word && !low) return undefined;
  // (AlO, GaO, InO, BiO and BiS, one of each: the two atoms, with no hydrogen)
  if (low && metals === 1 && !halogen) return { atoms: [ion(z, 0), ion(other, 0)], bonds: [{ a: 0, b: 1, order: 2 }] };
  if (metals > MOST_METALS) return isMetal(z) && oxygens > 1 ? null : undefined;

  const atom = (el: number): MiniAtom => ({ z: el, charge: 0, aromatic: false, dummy: false, hCount: 0 });
  const atoms: MiniAtom[] = Array.from({ length: metals }, () => atom(z)), bonds: MiniBond[] = [];
  const state = atoms.map(() => 0);
  const join = (el: number, to: number[], order: number) => {
    atoms.push(atom(el));
    for (const i of to) { bonds.push({ a: i, b: atoms.length - 1, order }); state[i] += order; }
  };
  /** Two sulfurs joined to each other and to the metal, an S2 2−. */
  const pair = () => {
    join(other, [0], 1);
    join(other, [0], 1);
    bonds.push({ a: atoms.length - 2, b: atoms.length - 1, order: 1 });
  };
  const place = tablePosition(z)!;
  // (the f-block's elements are all read as group 3's: its places in the table run on under the other groups)
  const group = place.row > 7 ? 3 : place.col;
  if (metals === 1 && !halogen && other !== 8 && (pyrite || (oxygens === 3 && (group === 4 || group === 5)) || (oxygens === 4 && group === 5))) {
    // (TiS3 is Ti4+, S2− and S2 2−: S. Furuseth et al., Acta Chem. Scand. 1975, A29, 623; patronite, VS4, V4+ and two
    // S2 2−: R. Allmann et al., Monatsh. Chem. 1964, 95, 1434)
    if (oxygens % 2) join(other, [0], 2);
    for (let i = 0; i < Math.floor(oxygens / 2); i++) pair();
  } else if (group === 14 && metals === 3 && oxygens === 4) {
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
  // (silver(I,III) oxide, Ag2O2, has one of each, not two silver(II): Greenwood and Earnshaw, 2nd ed., ch. 28)
  if (z === 47 && metals === 2 && oxygens === 2 && other === 8) {
    bonds.length = 0;
    bonds.push({ a: 0, b: 2, order: 1 }, { a: 1, b: 2, order: 1 }, { a: 1, b: 3, order: 2 });
    return { atoms, bonds };
  }
  // (NiO3 and CoO3: no oxide, and no oxo ion has that formula either; left unread, not given a hydrogen)
  if (metals === 1 && other === 8 && !halogen && oxygens === 3 && group >= 9 && group < 13 && state[0] > HIGHEST_STATE[SYMBOLS[z]]) return null;
  // (nor WO4, CrO4, FeO4 or Rh2O6, ions with their charge missing, nor PrO3 and NpO4: left unread too; but MnO4 asks for its −,
  // and IrO4 is a molecule: Y. Gong et al., Angew. Chem. Int. Ed. 2009, 48, 7879)
  if (isMetal(z) && z !== 25 && z !== 77 && other === 8 && !halogen && (metals > 1 || oxygens > 3 || (word && oxygens > 2)) && state.some((s) => s > highestState(z))) return null;
  // (nor Si2O, Ge2S and SiSe3, which no silicon or germanium compound is)
  if ((z === 14 || z === 32) && (metals > 1 ? oxygens < metals : halogen || oxygens > 2)) return null;
  // (MnO3 is manganate with its charge missing)
  // (Pr2O5 is no oxide and no propyl compound either: left unread)
  if (word && metals > 1 && state.some((s) => s > highestState(z))) return null;
  if (!state.every((s) => s <= highestState(z)) || (z === 25 && metals === 1 && other === 8 && !halogen)) return undefined;
  // (a p-block element's states go by twos: tin is 2 or 4, bismuth 3 or 5; one drawn between would take a hydrogen)
  // (but not lead's or thallium's in Pb2O, whose valence the molfile writer states)
  if (group > 12 && state.some((s) => (s - group) % 2) && (oxygens > 1 || hasImplicitH(z))) return metals > 1 && oxygens > 1 ? null : undefined;
  return { atoms, bonds };
}

/** A metal's oxide or halide typed on its own (metalOxide, metalHalide): null for one that is no such compound, undefined for any other label. */
export const metalCompound = (label: string): MiniGraph | null | undefined => metalHalide(label) ?? metalOxide(label);

/** The states of the halides read here: silicon(II), germanium(II) and tin(II), group 13's from (I), and those of the metals whose symbols are groups' too. */
const HALIDES: Record<string, readonly number[]> = Object.assign(Object.create(null) as Record<string, readonly number[]>, {
  Si: [2], Ge: [2], Sn: [2], Al: [1, 2], Ga: [1, 2], In: [1, 2], Pr: [3, 4], Ac: [3], Np: [3, 4, 5, 6],
});

/**
 * A halide typed on its own that the label reader's valences would give hydrogens (GeCl2, SiF2, GaCl) or read as a group's
 * (PrCl3, NpCl4, AcCl3; but PrCl is propyl chloride and AcCl acetyl chloride): the metal with its halogens and nothing else.
 * Undefined for any other label. (Greenwood and Earnshaw, as HIGHEST_STATE, each group's section on its halides.)
 */
function metalHalide(label: string): MiniGraph | undefined {
  const m = /^([A-Z][a-z])(F|Cl|Br|I)(\d?)$/.exec(label.trim().replace(/^\(([A-Za-z\d]{2,6})\)$/, '$1')), n = Number(m?.[3] || 1);
  if (!m || !HALIDES[m[1]]?.includes(n)) return undefined;
  // (praseodymium(IV), neptunium(V) and (VI) only as fluorides, neptunium(IV) not as the iodide)
  if ((n > 4 || (n === 4 && m[1] === 'Pr')) && m[2] !== 'F') return undefined;
  if (m[1] === 'Np' && n === 4 && m[2] === 'I') return undefined;
  const atom = (symbol: string): MiniAtom => ({ z: elementNumber(symbol)!, charge: 0, aromatic: false, dummy: false, hCount: 0 });
  return { atoms: [atom(m[1]), ...Array.from({ length: n }, () => atom(m[2]))], bonds: Array.from({ length: n }, (_, i) => ({ a: 0, b: i + 1, order: 1 })) };
}
