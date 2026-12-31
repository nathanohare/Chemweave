// Where a label's own isotope and radical go when the label becomes atoms: the drawn atom's mass
// number and unpaired electrons (a ¹³C typed CH2, an ¹⁸O typed OMe, a CH radical) are kept beside the
// label's text, which doesn't say them, and belong to the label's first atom only when that is the
// drawn atom's element. An H-first label on a hydrogen atom (HN on a deuterium) doesn't pass the
// hydrogen's mass to its N. The molfile writer (M  ISO, M  RAD), the CDXML writer (the inner atom's
// Isotope and Radical) and Expand Label all ask this, so a saved file and an expanded label agree.
//
// A label typed hydrogen first (HC, H2C, HN, HOCH2) gives its atom the element H too (editor.ts,
// labelByRule), though a carbon was labeled: a mark that can't be a hydrogen's is then its heavy
// atom's, and with more than one heavy atom the one the label is joined through (its first atom: the C
// of HCO and HOCH2, the O of H3CO). A mass number above 3 is no hydrogen's (tritium, ³H,
// is its heaviest natural isotope: IUPAC Red Book 2005, IR-3.3.2), nor is an unpaired electron on an
// atom with a label of its own.

import { elementNumber, implicitHydrogens, isMetal, negativeChargeSite, negativeChargeSites } from './elements';
import { labelCharge } from '../label-charge';
import { NICKNAMES, atomLabelGraph, kekulize, labelGraph, type MiniGraph } from './labels';

/** The masses set on the atoms of a label with several heavy atoms, by element: the natural isotopes (IUPAC, Isotopic
 *  compositions of the elements 2009, Pure Appl. Chem. 2011, 83, 397) and the usual tracers ¹¹C, ¹⁴C, ¹⁸F, ³²P, ³³P, ³⁵S, ¹²³I to ¹²⁵I and ¹³¹I. */
const MASSES: Record<number, readonly number[]> = {
  5: [10, 11], 6: [11, 12, 13, 14], 7: [14, 15], 8: [16, 17, 18], 9: [18, 19], 14: [28, 29, 30], 15: [31, 32, 33],
  16: [32, 33, 34, 35, 36], 17: [35, 37], 34: [74, 76, 77, 78, 80, 82], 35: [79, 81], 53: [123, 124, 125, 127, 131],
};

/** The heavy atoms a label typed hydrogen first names, in order ("HOCH2": O, C), each its element and whether it is one atom alone, not
 *  the O of "HNO2" or the C of "H(CH2)2OH"; none for any other label ("Hg", "Ph"). */
function heavyOf(label: string): { z: number; one: boolean }[] {
  if (!/^H[\d₀-₉]{0,2}[A-Z(]/.test(label)) return [];
  const text = label.slice(0, 200), out: { z: number; one: boolean }[] = [], open: number[] = [];
  for (const [, el, n, bracket, times] of text.matchAll(/([A-Z][a-z]?)([\d₀-₉]?)|([()])([\d₀-₉]?)/g)) {
    if (bracket === '(') open.push(out.length);
    else if (bracket) { const from = open.pop() ?? out.length; if (times) for (let i = from; i < out.length; i++) out[i].one = false; }
    else if (el !== 'H') out.push({ z: elementNumber(el) ?? 0, one: !n });
  }
  return out;
}

/**
 * Whether a label's own isotope or radical (`mark`) goes on the label's first atom, of element `firstZ`, for a drawn atom
 * of element `z`: when that is the same element, or the label was typed hydrogen first and the mark is not a hydrogen's (a
 * mass number, `mark`, above 3, or a radical, 'radical'). With several heavy atoms the mass must be one of the first atom's
 * element and of no other in the label: a 13 on H3CO, joined through its O, is not the oxygen's, and is left out. So is any
 * mark where the first atom is one of several written together, the O of HNO2 (read as joined through an O): which is not said.
 */
export function labelMarksGoTo(z: number | undefined, firstZ: number | undefined, label?: string | null, mark?: number | 'radical'): boolean {
  if (firstZ === undefined) return false;
  if (firstZ === z) return true;
  if (z !== 1 || !label) return false;
  const heavy = heavyOf(label);
  if (!heavy.length || firstZ === 1) return false;
  if (mark !== 'radical' && !(typeof mark === 'number' && mark > 3)) return false;
  if (heavy.length === 1) return heavy[0].z === firstZ && heavy[0].one;
  if (!heavy.some((h) => h.z === firstZ && h.one)) return false;
  if (mark === 'radical') return true;
  return !!MASSES[firstZ]?.includes(mark) && !heavy.some((h) => h.z !== firstZ && (h.z === 0 || MASSES[h.z]?.includes(mark)));
}

/** The element that has the mass number (above 3) an older version kept on the hydrogen of a label typed hydrogen first: its one heavy
 *  element (H3Sn), or the only one with that mass, the S of H2SO4 for 34 and the Sn of H2SnBr for 119; 0 where it can't be told. `possible`: whether an element not in MASSES can have it (isotopeOk). */
export function massOwner(label: string, mass: number, possible: (z: number, mass: number) => boolean): number {
  const heavy = [...new Set(heavyOf(label).map((h) => h.z))].filter((z) => z > 1);
  if (heavy.length < 2) return heavy[0] ?? 0;
  const can = heavy.filter((z) => (MASSES[z] ? MASSES[z].includes(mass) : possible(z, mass)));
  return can.length === 1 ? can[0] : 0;
}

/**
 * Puts a label's own charge (kept apart from its text: NH3 with a +) on the atom of its graph that takes it: the
 * first, or for a negative one the atom the molfile writer gives it (CO2 − is the carboxylate's O⁻), in the place of
 * one of that atom's hydrogens. None when the label writes its charge too (NMe3+): its atoms carry it already.
 * `used` is each atom's bond total, the first's with the label's bond to the rest. `to`: the atom, where the caller knows it.
 * A ligand's charge of two or more, salen's 2−, goes on its donors, one each (negativeChargeSites), as in a molfile. Returns that atom, the first of them, or -1.
 */
export function placeLabelCharge(label: string, atoms: { z: number; charge: number; hCount?: number }[], used: readonly number[], charge: number, to: number | undefined, bonds: readonly { a: number; b: number; order: number }[]): number {
  if (!charge || labelCharge(label)) return -1;
  const hs = (i: number) => atoms[i].hCount ?? implicitHydrogens(atoms[i].z, Math.ceil(used[i] - 1e-6), atoms[i].charge);
  const at = to ?? negativeChargeSite(atoms, used, 0, charge, (i) => hs(i) > 0, bonds);
  if (at < 0) return -1;
  const shared = to === undefined && charge < -1 && NICKNAMES[label] && !atoms.some((x) => isMetal(x.z)) ? negativeChargeSites(atoms, bonds, -charge) : null;
  if (shared) {
    for (const k of shared) { atoms[k].charge = -1; if (atoms[k].hCount) atoms[k].hCount! -= 1; }
    return shared[0];
  }
  const m = atoms[at];
  // (a borate keeps its hydrogens, the BH3 of CH2BH3 −)
  // (on the first atom, an N or O joined to the rest with no room for them all, the NHMe of N-methylacetamide's anion)
  const full = at === 0 && charge === -1 && (m.z === 7 || m.z === 8) && used[0] + (m.hCount ?? 0) > (m.z === 7 ? 2 : 1);
  // (nor does a carbon a bond short lose one, the CH of MeO2CCHCO2Me −: the charge is in the place of its fourth bond)
  const short = m.z === 6 && Math.ceil(used[at] - 1e-6) + (m.hCount ?? 0) === 3;
  if (charge < 0 && (at !== 0 || full) && m.hCount && m.z !== 5 && m.z !== 13 && !short) m.hCount -= 1;
  m.charge += charge;
  return at;
}

/**
 * A label's graph with the − typed at its end on its first atom, an N or O joined to the rest (`ext`), or a P, S, As or Se
 * with only hydrogens: without the hydrogen the − replaces, the NHMe- of CH3–N⁻–CH3, the SH- of a thiolate.
 */
export function typedAnion(g: MiniGraph, label: string, ext: number): MiniGraph {
  const m = g.atoms[0];
  if (!ext || !m?.hCount || m.charge !== -1 || labelCharge(label) !== -1) return g;
  const room = m.z === 7 || m.z === 8 || g.atoms.length === 1 ? { 7: 2, 8: 1, 15: 2, 16: 1, 33: 2, 34: 1 }[m.z] : undefined;
  if (room === undefined) return g;
  const used = kekulize(g).reduce((t, b) => t + (b.order !== 9 && (b.a === 0 || b.b === 0) ? b.order : 0), ext);
  return used + m.hCount > room ? { ...g, atoms: g.atoms.map((x, i) => (i ? x : { ...x, hCount: x.hCount! - 1 })) } : g;
}

/**
 * A label's atoms and bonds with the charge kept beside its text (`charge`) on the atom that takes it (placeLabelCharge),
 * `ext` being what the label's bonds to the rest use (`to`: the atom, where the caller knows it). The graph itself when there is no such charge.
 */
export function withLabelCharge(g: MiniGraph, label: string, charge: number, ext: number, to?: number): MiniGraph {
  if (!charge || labelCharge(label)) return typedAnion(g, label, ext);
  const atoms = g.atoms.map((m) => ({ ...m }));
  const used = atoms.map((_, k) => (k === 0 ? ext : 0));
  for (const b of kekulize(g)) if (b.order !== 9) { used[b.a] += b.order; used[b.b] += b.order; }
  placeLabelCharge(label, atoms, used, charge, to, g.bonds);
  return { ...g, atoms };
}

/**
 * Which atom of a label (elements `zs`, in the label's own order) has the drawn atom's isotope (`iso`): the
 * first when it is that element (labelMarksGoTo), else, in a label typed hydrogen first and read
 * from its other end (the Sn of H3SnCH2, whose first atom is the CH2), the only one of that element. So is it in any
 * label for an element other than carbon, as a file gives it (the ¹⁸O of CH2OH; a carbon is any relabeled atom's), but
 * not in one just typed over the atom (`typed`), whose new first atom takes its place. -1 for none.
 */
export function labelIsotopeAtom(label: string, z: number, zs: readonly number[], iso?: number, typed = false): number {
  if (labelMarksGoTo(z, zs[0], label, iso)) return 0;
  if (z === 1 || ((typed || z === 6) && !/^[HDT]\d*[A-Z(]/.test(label.trim()))) return -1;
  const k = zs.indexOf(z);
  return k >= 0 && zs.indexOf(z, k + 1) < 0 ? k : -1;
}

/**
 * Whether a label written with its charge in the text (`text`, CH2NH3+) is another species than the same label with that
 * charge beside it (`bare`, CH2NH3 and `charge`), which goes on one atom by rule, the CH2: the text then has to keep its
 * sign. `inner` has the charge of each atom as the file gives them, [element, charge, whether it joins the rest, where the file says]: a file whose charge is
 * where the rule puts it says the second. `ext`: what the label's bonds to the rest use.
 */
export function signIsTheTexts(text: string, bare: string, charge: number, ext: number, inner: readonly (readonly [number, number, boolean?])[], /** Whether the atom has a bond: `ext` is 0 too where its only one is a lone pair given to a metal. */ joined = ext > 0): boolean {
  if (!charge || labelCharge(text) !== charge) return false;
  const typed = labelGraph(text, ext), plain = atomLabelGraph({ label: bare, charge }, ext);
  if (!typed || !plain) return false;
  // (sulfate alone is read whole with its two charges, one on each of two oxygens, which one atom's −2 is not)
  const beside = withLabelCharge(plain, bare, charge, ext);
  // (a first atom full with its written hydrogens, the CH2 of CH2CO2−, passes the charge on: the same
  // species either way, and the sign stays in the text, as it was typed; and so does the + of an
  // ammonium at the other end, Me2NCH2CH2NMe3+)
  const passed = (!!plain.atoms[0].hCount || charge === 1) && beside.atoms[0].charge === plain.atoms[0].charge;
  if ((ext > 0 || Math.abs(charge) === 1) && !passed && species(typed) === species(beside)) return false;
  // (a file that says which atom joins the rest has the charge on that one where the text has it there: NN+ with its + on the first N or on the second)
  const known = joined && inner.filter((x) => x[2]).length === 1;
  const charges = (l: readonly (readonly [number, number, boolean?])[]) => l.filter(([, q]) => q).map(([z, q, joins]) => `${z}:${q}${known && joins ? '*' : ''}`).sort().join(' ');
  return charges(inner) === charges(typed.atoms.map((m, k) => [m.z, m.charge, !k] as const));
}

const HALOGENS = new Set([9, 17, 35, 53]);

/** A label's graph as text, whatever order its atoms come in: each atom with its charge and bonds. The − of BF4−, which a reader may give an F, is the B's. */
function species(g: MiniGraph): string {
  const near = g.atoms.map(() => [] as { to: number; order: number }[]);
  for (const b of g.bonds) { near[b.a].push({ to: b.b, order: b.order }); near[b.b].push({ to: b.a, order: b.order }); }
  const charge = g.atoms.map((m) => m.charge);
  g.atoms.forEach((m, k) => {
    const c = near[k].length === 1 ? near[k][0].to : -1;
    if (m.charge && HALOGENS.has(m.z) && c >= 0 && !HALOGENS.has(g.atoms[c].z)) { charge[c] += charge[k]; charge[k] = 0; }
  });
  // (the first atom, which joins the rest, is told from the others: the N of NHC6H4NH3+ with the + from the one without)
  return g.atoms.map((m, k) => `${k ? '' : '*'}${m.z}:${charge[k]}(${near[k].map((n) => `${n.order}*${g.atoms[n.to].z}:${charge[n.to]}`).sort().join()})`).sort().join(' ');
}
