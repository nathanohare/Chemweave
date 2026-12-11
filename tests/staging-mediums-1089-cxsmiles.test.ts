// CXSMILES parts a drawing leaves out, said on every path that draws a SMILES (coordinators #1089).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('Structure from SMILES ▸ CXSMILES parts a drawing leaves out', () => {
  it('are said wherever a SMILES is drawn, as pasting one says', async () => {
    const { cxLeftOutNote, cxSmilesLeftOut } = await import('../src/chem/reaction-io');
    // poly(ethylene): a repeat unit with polymer brackets (Daylight CXSMILES Sg field)
    expect(cxLeftOutNote('*CC* |Sg:n:1,2::ht|')).toMatch(/S-groups \(polymer brackets, data\) were left out/);
    expect(cxLeftOutNote('CCO')).toBe('');
    // (enhanced stereo is drawn, so nothing is said)
    expect(cxLeftOutNote('C[C@H](N)C(=O)O |&1:1|')).toBe('');
    // a field after a space
    expect(cxSmilesLeftOut(' Sg:n:1::ht')).toEqual(['S-groups (polymer brackets, data)']);
    expect(cxSmilesLeftOut('a:1, LN:0:1.3')).toEqual(['link nodes']);
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8');
    // Structure from Name or SMILES, the name box of the drawing dialogs, the species box and the Energy Diagram's paste
    expect(main.match(/cxLeftOutNote\(/g)?.length).toBeGreaterThanOrEqual(4);
    const ops = readFileSync(join(__dirname, '..', 'src/cli/ops.ts'), 'utf8');
    expect(ops).toMatch(/const note = cxLeftOutNote\(t\); return \{ molblock: mb, smiles: t, warnings: note \? \[note\] : \[\]/);
  });
});
