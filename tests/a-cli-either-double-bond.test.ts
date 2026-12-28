// @vitest-environment jsdom

// A SMILES that leaves a double bond's geometry open is drawn crossed by the command line and MCP draw, not as E.
// No source needed: each SMILES is what goes in.

import { describe, expect, it } from 'vitest';
import { drawingOfMany, structures } from '../src/cli/ops';

async function read(smiles: string): Promise<{ crossed: number; out: string }> {
  const d = await drawingOfMany([{ text: smiles, kind: 'smiles' }]);
  const [s] = await structures(d.doc) as unknown as { smiles: string }[];
  return { crossed: [...d.doc.bonds.values()].filter((b) => b.order === 2 && b.display === 'wavy').length, out: s.smiles };
}

describe('a double bond the SMILES leaves open', () => {
  it('is drawn crossed and stays open', async () => {
    for (const smiles of ['CC=CC', 'CCC(C)=C(C)Cl']) {
      const r = await read(smiles);
      expect([smiles, r.crossed, r.out.includes('/')]).toEqual([smiles, 1, false]);
    }
  });
  it('is plain where there is one, or no choice', async () => {
    expect((await read('C/C=C/C')).out).toContain('/');
    for (const smiles of ['C/C=C/C', 'CC=C(C)C', 'C=CC', 'C1CCC=CC1', 'c1ccccc1', 'CC(C)=O']) expect([smiles, (await read(smiles)).crossed]).toEqual([smiles, 0]);
  });
}, 60000);
