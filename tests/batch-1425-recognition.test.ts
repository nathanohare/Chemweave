import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { checkRead } from '../src/recognise/check';
import { addReadAt, readPlaced } from '../src/recognise/to-drawing';
import type { ReadGraph } from '../src/recognise/molscribe';

// OpenSMILES specification 3.9.1, tetrahedral chirality. Looking from F,
// H, Cl and Br run counterclockwise for @. Coordinates are drawing fixtures.
function reading(center: string, edge: number): ReadGraph {
  return {
    smiles: `F${center}(Cl)Br`,
    symbols: ['F', center, 'Cl', 'Br'],
    coords: [[0, -1], [0, 0], [-1, 1], [1, 1]],
    edges: [[0, edge, 0, 0], [edge === 6 ? 5 : edge === 5 ? 6 : 1, 0, 1, 1], [0, 1, 0, 0], [0, 1, 0, 0]],
    atomScores: [1, 1, 1, 1], confidence: 1,
  };
}

describe('picture stereochemistry, #1425', () => {
  it('checks wedge sense against the order in the SMILES', () => {
    expect(readPlaced(reading('[C@H]', 6)).problems).toEqual([]);
    expect(readPlaced(reading('[C@@H]', 5)).problems).toEqual([]);
    expect(readPlaced(reading('[C@@H]', 6)).problems.join(' ')).toMatch(/opposite way/);
    expect(readPlaced(reading('[C@H]', 1)).problems.join(' ')).toMatch(/without a wedge/);
  });

  it('asks about an unspecified center, leaving its configuration unset', () => {
    const place = (g: ReadGraph) => {
      const d = new Doc();
      let problems: string[] = [];
      d.edit('Read', () => { problems = addReadAt(d, g, g.coords).problems; });
      expect([...d.bonds.values()].every((b) => b.display === 'solid')).toBe(true);
      return problems.join(' ');
    };
    expect(place(reading('C', 1))).toMatch(/possible stereocenter/);
    const same = reading('C', 1);
    same.symbols[3] = 'Cl';
    same.smiles = 'FC(Cl)Cl';
    expect(place(same)).not.toMatch(/possible stereocenter/);
  });

  it('detects lost AI stereochemistry and counts @@ once', async () => {
    const d = new Doc(), g = reading('C', 1);
    d.edit('Read', () => { addReadAt(d, g, g.coords); });
    const block = toMolfile(d, d.atoms.keys()).molblock;
    const run = (smiles: string) => checkRead({ kind: 'smiles', smiles: 'F[C@@H](Cl)Br', note: '', ms: 0 }, d.style, {
      smilesToMol: async () => block, molToSmiles: async () => smiles,
    });
    expect((await run('FC(Cl)Br')).problems.join(' ')).toMatch(/could not be confirmed/);
    expect((await run('Br[C@H](Cl)F')).problems).toEqual([]);
  });
});
