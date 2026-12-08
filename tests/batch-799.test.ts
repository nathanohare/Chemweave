// @vitest-environment jsdom
// Coordinators batch #799 (structure chemistry, 2 of 5). Drawings are built here in code, with
// textbook structures (chlorobenzene and bromobenzene as the element list [Cl, Br] on benzene).
// Molfile alias lines follow BIOVIA CTfile Formats (2020): "A  nnn" and the alias text on the next line.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { genericNamesOf } from '../src/chem/markush';
import { genericAtoms } from '../src/si/chem';

const L = 30;
/** Benzene with one carbon carrying `label` (an element list or an R group). */
function benzeneWith(label: string): Doc {
  const d = new Doc();
  d.bulk(() => {
    const ring = Array.from({ length: 6 }, (_, i) => d.addAtom(L * Math.cos(i * Math.PI / 3), L * Math.sin(i * Math.PI / 3)).id);
    ring.forEach((id, i) => d.addBond(id, ring[(i + 1) % 6], i % 2 ? 1 : 2));
    const x = d.addAtom(2 * L, 0);
    d.updateAtom(x.id, { label });
    d.addBond(ring[0], x.id);
  });
  return d;
}

describe('generic structures: no masses for element lists and R groups (#642)', () => {
  it('the command line gives no formula or masses for a structure with an element list or an R group', async () => {
    const { structures } = await import('../src/cli/ops');
    for (const label of ['[Cl, Br]', 'R1']) {
      const [s] = await structures(benzeneWith(label));
      expect(s.mw, label).toBe(0);
      expect(s.formula, label).toBe('');
      expect(s.error, label).toMatch(/no formula or masses/);
    }
  });
  it('names [Cl,Br] and [Cl, Br] once', () => {
    const d = benzeneWith('[Cl,Br]');
    const e = benzeneWith('[Cl, Br]');
    d.bulk(() => { for (const a of e.atoms.values()) d.addAtom(a.x + 200, a.y, a.z).id; });
    const ids = new Set(d.atoms.keys());
    const second = [...d.atoms.values()].find((a) => a.x === 2 * L + 200)!;
    d.bulk(() => d.updateAtom(second.id, { label: '[Cl, Br]' }));
    expect(genericNamesOf(d, ids)).toEqual(['[Cl, Br]']);
  });
  it('SI checks name an element list by its own text, not as R', () => {
    const d = benzeneWith('[Cl, Br]');
    const ex = toMolfile(d, new Set(d.atoms.keys()), '', { files: true });
    expect(genericAtoms(ex.molblock)).toEqual(['[Cl, Br]']);
  });
});
