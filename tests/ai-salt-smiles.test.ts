// A salt's SMILES from an AI model with a space round its dot: the engine reads only up to the first
// space, so the counterion was lost without a word (Import Structures, the AI assistant).
import { describe, expect, it } from 'vitest';
import { checkRead } from '../src/recognise/check';
import { parseAnswer } from '../src/ai/assistant';
import { molToSmiles, smilesToMol } from '../src/cli/engine';
import { Doc } from '../src/model';

describe('an AI model\'s SMILES with a space in it', () => {
  const read = (smiles: string) => checkRead({ kind: 'smiles', smiles, note: '', ms: 0 }, new Doc().style, { smilesToMol, molToSmiles });
  it('is read whole round a salt\'s dot, and what is left out after another space is said', async () => {
    for (const s of ['CC[NH3+] .[Cl-]', 'CC[NH3+]. [Cl-]', 'CC[NH3+] . [Cl-]']) {
      const got = await read(s);
      expect([got.doc.atoms.size, got.smiles!.includes('Cl'), got.problems], s).toEqual([4, true, []]);
    }
    expect((await read('CCO CCN')).problems.join()).toContain('(CCN) was not read');
  });
  it('is a structure in the assistant\'s answer too', () => {
    const { actions } = parseAnswer('Here.\n```json\n{"actions":[{"type":"structure","smiles":"CC[NH3+] .[Cl-]","replace":false}]}\n```');
    // no source needed: the answer's own text without the space
    expect(actions).toMatchObject([{ type: 'structure', smiles: 'CC[NH3+].[Cl-]' }]);
  });
});
