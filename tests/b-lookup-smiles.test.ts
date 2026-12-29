// What a drawn structure with stereo groups is looked up on PubChem and Common Chemistry by.
import { describe, expect, it } from 'vitest';
import { ask } from '../src/cli/engine';
import { addLookups, lookupOf, type LookedUp } from '../src/chem/lookup-smiles';
import { toMolfile } from '../src/chem/molfile';
import { askedAs } from '../src/chem/pubchem';
import { Doc } from '../src/model';

describe('PubChem ▸ a racemate', () => {
  it('drawn on the Canvas is looked up as one too, by the Analysis panel and by Find CAS RN', async () => {
    const analyze = (mols: { molblock: string; map: number[] }[]) => ask<'analyze'>({ type: 'analyze', mols });
    // (alanine; with an "and" or an "or" group, or none)
    const looked = async (enhStereo?: { type: 'and' | 'or' | 'abs'; group: number }) => {
      const doc = new Doc();
      doc.bulk(() => {
        const c = doc.addAtom(0, 0, 6, enhStereo ? { enhStereo } as never : {}).id, acid = doc.addAtom(12.5, 7.2).id;
        doc.addBond(c, doc.addAtom(-12.5, 7.2).id, 1);
        doc.addBond(c, acid, 1);
        doc.addBond(acid, doc.addAtom(12.5, 21.6, 8).id, 2);
        doc.addBond(acid, doc.addAtom(25, 0, 8).id, 1);
        doc.addBond(c, doc.addAtom(0, -14.4, 7).id, 1, 'wedge');
      });
      // (as main.ts weighs a structure: no groups in its molfile)
      const m = toMolfile(doc, doc.atoms.keys()), [r] = (await analyze([{ molblock: m.molblock, map: m.map }])).results;
      expect(r.smiles).toContain('@');
      expect(r.smiles).not.toContain('|');
      await addLookups(doc, [{ r, atoms: doc.atoms.keys(), species: undefined }], [], analyze);
      return { r, key: lookupOf(r) };
    };
    const plain = await looked(), and = await looked({ type: 'and', group: 1 }), or = await looked({ type: 'or', group: 1 });
    expect([plain.key === plain.r.smiles, /\|&1:\d+\|$/.test(and.key), /\|o1:\d+\|$/.test(or.key)]).toEqual([true, true, true]);
    expect(askedAs(and.key)[0]).toMatchObject({ as: 'without' });
    expect(askedAs(and.key)[0].smiles).not.toContain('@');
    expect(askedAs(or.key)).toMatchObject([{ as: 'drawn' }]);
  }, 60_000);

  it('is not looked up as the enantiomer drawn when the engine stops part way, and is once it answers', async () => {
    // (a center in the engine's place, its answers given here: its center in an "and" group)
    const doc = new Doc();
    doc.bulk(() => {
      const c = doc.addAtom(0, 0, 6, { enhStereo: { type: 'and', group: 1 } } as never).id;
      doc.addBond(c, doc.addAtom(-12.5, 7.2).id, 1);
      doc.addBond(c, doc.addAtom(12.5, 7.2).id, 1);
      doc.addBond(c, doc.addAtom(0, -14.4, 7).id, 1, 'wedge');
    });
    const r = { smiles: 'C[C@H](N)C' } as LookedUp, one = [{ r, atoms: doc.atoms.keys(), species: undefined }];
    await addLookups(doc, one, [], async () => { throw new Error('the engine stopped'); });
    expect([r.lookupFailed, lookupOf(r)]).toEqual([true, '']);
    await addLookups(doc, [{ ...one[0], atoms: doc.atoms.keys() }], [], async () => ({ results: [{ smiles: 'C[C@H](N)C |&1:1|' } as LookedUp] }));
    expect([!!r.lookupFailed, lookupOf(r)]).toEqual([false, 'C[C@H](N)C |&1:1|']);
  });
});
