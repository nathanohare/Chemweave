// Whether the number after a bracket's formula, [Rh(cod)Cl]2-, counts the bracket or is a charge, for text typed
// without superscripts (over an arrow, and in Chemistry Check).

import { isMetal, SYMBOLS } from './elements';

/** A ligand of anionic complexes with one charge, in brackets: cyanide, thiocyanate, cyanate, azide, nitrite, nitrate, or with two: oxalate,
 *  sulfate, sulfite, carbonate, thiosulfate ([1]); [2] how many. Never a nitrile or isocyanide, "(NCMe)", "(CNtBu)". */
const ION_LIGAND = /\((?:CN|NC|NCS|SCN|NCSe|SeCN|NCO|OCN|N3|NO2|ONO|NO3|(C2O4|SO4|SO3|CO3|S2O3))\)(\d*)/g;
/** A halide, OH, alkoxide, phenoxide, thiolate or carboxylate, a group that bridges two metals: [1] its name, [2] how many; not the carbenes IPr, IMes, ICy and IAd. */
const BRIDGING = /(Cl|Br|I(?!Pr|Mes|Cy|Ad|[a-z])|O(?:H|Me|Et|iPr|tBu|Ph|Ac|Piv|Tf|Bz)(?![a-z])|S(?:Me|Et|Ph|tBu)(?![a-z]))\)?(\d*)/g;
/** A hydride, after a ligand's brackets: the H of Rh(cod)H. */
const HYDRIDE = /\)\d*H(?![a-z])(\d*)/g;
/** The metals of an odd number of electrons whose neutral carbonyls are dimers by a metal–metal bond, Mn2(CO)10 and Co2(CO)8, where Fe(CO)4 and Cr(CO)5 with 2− are ions (Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, ch. 24 to 26). */
const CARBONYL_DIMER = /^\[(?:(?:Mn|Tc|Re)\(CO\)5|(?:Co|Rh|Ir)\(CO\)4)\]/;

/**
 * Whether a bracket's formula is half of a metal dimer rather than a dianion: one or two of the groups that
 * bridge two metals (a halide, OH, an alkoxide, a carboxylate) beside other ligands, as in [Rh(cod)Cl]2 and
 * [Ir(cod)(OMe)]2, or a ring ligand such as Cp. [PtCl4]2- and [Si(cat)3]2- are dianions, and so is a complex whose
 * halides, OH, carboxylates and ligands such as cyanide or oxalate have four charges or more ([Fe(CN)5Cl]3-, [PtCl2(C2O4)]2-,
 * [PtCl2Br2]2-), one with Cp and three of them or Cp2 and two ([CpFe(CN)2]2-, [Cp2TiCl2]2-), one with nothing but three halides
 * ([CuCl2Br]2-), a copper, silver or zinc with three ([Cu(acac)Cl2]2-), one with two metals in it, a dimer already ([Rh2(OAc)4Cl2]2-),
 * and a ring with no metal ([C5H5]2-).
 */
export function dimerUnit(formula: string): boolean {
  if (CARBONYL_DIMER.test(formula)) return true;
  const metals = [...formula.replace(/Cp|cp/g, '').matchAll(/([A-Z][a-z]?)(\d*)/g)].filter((m) => isMetal(SYMBOLS.indexOf(m[1])) && !/^(?:Ac|Pr|Np|Am|Cm|Pm|Es|No)$/.test(m[1]));
  if (metals.length === 1 && Number(metals[0][2]) > 1) return false;
  // (water is no OH, and a fluorine of C6F5, CF3 or PF3 is no fluoride, but on a P or B that is the ion's own: PF4Cl2, BF2Cl2)
  const f = formula.replace(/\(OH2\)/g, '').replace(metals.length ? /[CPB]\d{0,2}F\d{0,2}/g : /C\d{0,2}F\d{0,2}/g, '');
  const groups = [...f.matchAll(BRIDGING), ...[...f.matchAll(HYDRIDE)].map((m) => ['', 'H', m[1]])].map((m) => ({ name: m[1], n: Number(m[2] || 1) }));
  const ions = [...f.matchAll(ION_LIGAND)].reduce((t, m) => t + Number(m[2] || 1) * (m[1] ? 2 : 1), 0);
  const halides = groups.filter((g) => !/^(?:O(?:Me|Et|iPr|tBu|Ph)|S|H$)/.test(g.name)).reduce((t, g) => t + g.n, 0) + [...f.matchAll(/F(?![a-z])\)?(\d*)/g)].reduce((t, m) => t + Number(m[1] || 1), 0);
  const charges = halides + ions;
  if (/Cp|cymene|allyl|C5H5|C5Me5|C3H5/.test(f)) return !!metals.length && ions < 2 && charges < 3 && !(charges > 1 && /Cp\*?2|\((?:C5H5|C5Me5|Cp\*?)\)2/.test(f));
  if (charges > 2 && metals.length && /^\[?[A-Z][a-z]?(?:\(?(?:F|Cl|Br|I)\)?\d*)+\]?$/.test(f.replace(/\]\d*$/, ']'))) return false;
  if (charges + (/acac/.test(f) ? 1 : 0) > 2 && /^(?:Cu|Ag|Zn|Cd|Hg)$/.test(metals[0]?.[1] ?? '')) return false;
  return charges < 4 && groups.some((g) => g.n <= 2);
}
