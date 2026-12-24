// A label with different groups on its atom, CMe(OH) or P(O)Ph between two bonds or CMeEt on one: its text doesn't say which group is on
// which side, so a wedge from it shows no R or S. Files, the engine, Check Structure and Expand Label all ask here.

import { outsideValence, type Atom, type Doc } from '../model';
import { labelBridge } from './diatomic-bridge';
import { isMetal, valenceOfBonds } from './elements';
import { labelMarksGoTo } from './label-own-marks';
import { atomLabelGraph, groupForm, type MiniGraph, type StereoRef } from './labels';
import { joinsLater } from './later-joins';
import { wedgeEnd } from './stereo';

/** Tin and lead are metals here, but have four groups round them and an R or S as silicon does, their hydrogens left unsaid. */
const TETRAHEDRAL_METALS: ReadonlySet<number> = new Set([50, 82]);

/** Numbers equal words alike. */
const numbered = (words: string[]): number[] => { const ids = new Map<string, number>(); return words.map((w) => { if (!ids.has(w)) ids.set(w, ids.size); return ids.get(w)!; }); };

/** Whether putting a list in ascending order takes an odd number of swaps; null where two are equal. */
function oddOrder(list: number[]): boolean | null {
  let swaps = 0;
  for (let i = 0; i < list.length; i++) for (let k = i + 1; k < list.length; k++) { if (list[i] === list[k]) return null; if (list[i] > list[k]) swaps++; }
  return swaps % 2 === 1;
}

/**
 * Do the bonds drawn to a label (`drawn` of them, one or two) leave open which side its groups are on? With two bonds, where two different
 * groups are on its first atom, CMe(OH); with one, where all on it differ and it can be a stereocenter, CMeEt with its hydrogen. Two alike,
 * CMe2 or SO2, make no stereocenter, and an atom whose own stereo the label gives has its sides said. `own`: the charge and radical kept
 * beside the label's text, which `g` doesn't have.
 */
export function hasTwoSides(g: MiniGraph, drawn = 2, own: { charge?: number; radical?: boolean } = {}): boolean {
  const head = g.atoms[0];
  if (g.atoms.length < 3 || head.dummy || head.chiral) return false;
  // (alternating ring bonds and hydrogens as the bonds leave them, so an aromatic spelling is its Kekulé one)
  const { kind: form, nb: next } = groupForm(g);
  if (next[0].length < 2) return false;
  // (a metal's wedge shows an R or S where it has four groups; one with more is drawn in space, which stays)
  if (isMetal(head.z) && !TETRAHEDRAL_METALS.has(head.z) && next[0].length + drawn > 4) return false;
  const flat = next[0].some((n) => n.order !== 1), charge = own.charge ?? 0;
  if (drawn === 1) {
    // (a flat C, or one with a charge or an odd electron, has no sides; nor has an N or B with none of its charge, NMeEt, or a double bond, NO2; nor an O or halogen)
    if (head.z === 6 && (flat || head.charge || own.radical)) return false;
    if (head.z < 14 && head.z !== 6 && (flat || ![5, 7].includes(head.z) || !(head.charge || (head.z === 7 ? charge > 0 : charge < 0)))) return false;
  }
  // (an O⁻ beside an =O on S or P is its equal by resonance: a sulfinate's or a phosphinate's two)
  const equalO = (i: number): boolean => head.z >= 14 && g.atoms[i].z === 8 && next[i].length === 1 && !g.atoms[i].iso && !g.atoms[i].hCount
    && (next[i][0].order === 2 || g.atoms[i].charge === -1 || charge < 0);
  // (alike groups get the same number however each is written, Me and CH3 or CH(OH)Me and CHMe(OH): numbered by what is round each atom, round by
  // round, until no more of them differ)
  const order = (n: { order: number; ring: boolean }): string => (n.ring ? 'ring' : String(n.order));
  const settle = (from: number[]): number[] => {
    let kind = from;
    for (let round = 0, kinds = new Set(kind).size; round < g.atoms.length; round++) {
      const was = kind;
      kind = numbered(g.atoms.map((_, k) => `${was[k]}|${next[k].map((n) => `${k && n.to ? order(n) : ''}:${was[n.to]}`).sort().join()}`));
      const now = new Set(kind).size;
      if (now === kinds) break;
      kinds = now;
    }
    return kind;
  };
  let kind = settle(numbered(g.atoms.map((a, k) => (k === 0 ? 'label' : equalO(k) ? 'O' : `${form[k]}:${a.dummy ? a.generic ?? '*' : ''}:${a.rad ?? 0}`))));
  if (g.atoms.some((a) => a.chiral || a.dbl?.length)) {
    // (then by the stereo a contracted group keeps, an (R) and an (S) sec-butyl or an E and a Z alkene: told by the numbers of what is round it. Twice,
    // for a center that only others' stereo makes one)
    const bySid = new Map(g.atoms.flatMap((a, k) => (a.sid === undefined ? [] : [[a.sid, k] as const])));
    for (let n = 0; n < 2; n++) {
      const was = kind, rank = (r: StereoRef): number => (typeof r === 'number' ? was[bySid.get(r) ?? 0] : r === 'H' ? -1 : -2);
      kind = settle(numbered(g.atoms.map((a, k) => {
        let word = String(was[k]);
        if (a.chiral) { const odd = oddOrder(a.chiral.ref.map(rank)); if (odd !== null) word += odd === (a.chiral.at === '@') ? '@' : '@@'; }
        for (const d of a.dbl ?? []) {
          // (the side of the higher-numbered neighbor at each end, whichever the mark names)
          const top = (at: number, other: number, ref: StereoRef): boolean => next[at].every((x) => x.to === other || was[x.to] <= rank(ref));
          const to = bySid.get(d.to);
          if (to !== undefined) word += d.same === (top(k, to, d.mine) === top(to, k, d.theirs)) ? 'Z' : 'E';
        }
        return word;
      })));
    }
  }
  const different = new Set(next[0].map((n) => (equalO(n.to) ? 'O' : `${order(n)}:${kind[n.to]}`))).size;
  return drawn === 1 ? different === next[0].length : different > 1;
}

/** The wedges and hashes from a label with different groups on its atom, on one bond or between two: the ones that show no R or S. */
export function unsaidWedges(doc: Doc, a: Atom | undefined, given?: MiniGraph | null): number[] {
  if (!a?.label) return [];
  // (a hydrogen bond or a metal's dative bond to it says nothing of its sides)
  const all = (doc.adj.get(a.id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b));
  // (nor does one drawn to a later atom of the label, the O of CMe(OH))
  const { id, label } = a, own = valenceOfBonds(all.map((b) => b.order));
  const bonds = a.group ? all : all.filter((b) => !joinsLater(doc, id, label, own, b));
  if (bonds.length !== 1 && bonds.length !== 2) return [];
  const out = bonds.filter((b) => wedgeEnd(doc, b)?.at === id).map((b) => b.id);
  if (!out.length || labelBridge(doc, a)) return [];
  const g = given ?? atomLabelGraph(a, valenceOfBonds(bonds.map((b) => b.order)));
  if (!g) return [];
  const radical = !!a.radical && labelMarksGoTo(a.z, g.atoms[0].z, a.group ? null : label, 'radical');
  return hasTwoSides(g, bonds.length, { charge: a.charge, radical }) ? out : [];
}

/** What Check Structure says of such a wedge. */
export const UNSAID_WEDGE = 'This label has different groups on its atom and does not say which side each is on, so its wedge or hash shows no R or S. Draw the groups out to show one.';
