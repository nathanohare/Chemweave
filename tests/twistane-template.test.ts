import { describe, it, expect } from 'vitest';
import { templateById } from '../src/chem/templates';

// The bridges of a tricyclic cage: for every path of CH2 atoms between two of its four bridgeheads
// (the atoms with three ring bonds), how many atoms it holds, sorted. The von Baeyer name gives
// them, so they tell the ring systems apart without the code under test:
// - twistane, tricyclo[4.4.0.0³,⁸]decane (PubChem CID 5460768): bridges 0, 0, 1, 1, 2, 2
//   (C1–C6 and C3–C8 bonded; C2; C7; C4–C5; C9–C10);
// - protoadamantane, tricyclo[4.3.1.0³,⁸]decane: 0, 1, 1, 1, 1, 2;
// - adamantane, tricyclo[3.3.1.1³,⁷]decane (PubChem CID 9238): 1, 1, 1, 1, 1, 1.
// (IUPAC Recommendations 1999, Extension and Revision of the von Baeyer System, rule VB-6.)
/** Each bridge: how many atoms it holds and the two bridgeheads it joins. */
function bridgeList(id: string): { size: number; ends: [number, number] }[] {
  const t = templateById(id)!;
  const adj = t.atoms.map(() => [] as number[]);
  for (const [i, j] of t.bonds) {
    adj[i].push(j);
    adj[j].push(i);
  }
  const heads = adj.map((n, i) => (n.length === 3 ? i : -1)).filter((i) => i >= 0);
  const out: { size: number; ends: [number, number] }[] = [];
  for (const h of heads) {
    for (const first of adj[h]) {
      let prev = h;
      let at = first;
      let n = 0;
      while (adj[at].length === 2) {
        const next = adj[at][0] === prev ? adj[at][1] : adj[at][0];
        prev = at;
        at = next;
        n++;
      }
      // each bridge is walked from both ends: keep it once
      if (h < at) out.push({ size: n, ends: [h, at] });
    }
  }
  return out;
}
const bridges = (id: string): number[] => bridgeList(id).map((b) => b.size).sort((a, b) => a - b);

describe('cage templates have the ring system they are named for', () => {
  it('Twistane is tricyclo[4.4.0.0³,⁸]decane, not protoadamantane', () => {
    const t = templateById('twistane')!;
    expect(t.name).toBe('Twistane');
    expect(t.atoms).toHaveLength(10);
    expect(t.bonds).toHaveLength(12);
    expect(bridges('twistane')).toEqual([0, 0, 1, 1, 2, 2]);
    // and the two bridges of each size join four different bridgeheads (C1–C6 and C3–C8; C1–C3
    // through C2 and C6–C8 through C7; C3–C6 through C4–C5 and C8–C1 through C9–C10)
    for (const size of [0, 1, 2]) {
      const pair = bridgeList('twistane').filter((b) => b.size === size);
      expect(new Set(pair.flatMap((b) => b.ends)).size).toBe(4);
    }
  });
  it('Adamantane is tricyclo[3.3.1.1³,⁷]decane', () => {
    expect(bridges('adamantane-3d')).toEqual([1, 1, 1, 1, 1, 1]);
  });
});
