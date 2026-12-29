// @vitest-environment jsdom

// A double bond that a SMILES leaves open (neither E nor Z) is drawn crossed wherever a SMILES or a name is drawn, and stays open when it is read back.
// No source needed: each SMILES is what goes in. E and Z by IUPAC Recommendations 2013, P-93.4.2.

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { drawingOfMany, structures } from '../src/cli/ops';
import { smilesMolblock } from '../src/chem/smiles-molfile';
import { readBatchFile, type BatchDeps } from '../src/io/batch-convert';
import { checkRead } from '../src/recognise/check';
import { editableFromMolfile } from '../src/recognise/editable';
import { drawThings, type InkThing } from '../src/ai/ink-draw';
import { Doc, type Bond } from '../src/model';

type Engine = Parameters<typeof smilesMolblock>[0];
let rdkit: Engine;
beforeAll(async () => { rdkit = await createRequire(import.meta.url)('@rdkit/rdkit')() as Engine; }, 30000);
const molblock = (smiles: string): string => smilesMolblock(rdkit, smiles)!;
const crossed = (doc: { bonds: Iterable<Bond> }): number => [...doc.bonds].filter((b) => b.order === 2 && b.display === 'wavy').length;

describe('a double bond left open beside one that is given', () => {
  it.each([['C/C=C/C=CC', 1], ['CC=C/C=C/C', 1], ['C/C=C\\C=CC', 1], ['CC=CC=CC', 2], ['C1=CCCCCCCC1', 1], ['C/C=C/C=NO', 1], ['C/C=C/C1CCCCCCC=C1', 1]])('%s is drawn with %i crossed', async (smiles, n) => {
    const d = await drawingOfMany([{ text: smiles, kind: 'smiles' }]);
    expect(crossed(d.doc.contents())).toBe(n);
    const [s] = await structures(d.doc) as unknown as { smiles: string }[], marks = (t: string) => (t.match(/[/\\]/g) ?? []).length;
    expect(marks(s.smiles)).toBe(marks(smiles));
  });
  it('is cis in a ring of eight, 1,5-cyclooctadiene', async () => {
    const back = async (text: string) => { const d = await drawingOfMany([{ text, kind: 'smiles' }]); return [crossed(d.doc.contents()), ...(await structures(d.doc) as unknown as { smiles: string }[]).map((x) => rdkit.get_mol(x.smiles)?.get_stereo_tags?.().match(/\((?:E|Z)\)/g)?.join(''))]; };
    expect(await back('C1=CCCC=CCC1')).toEqual([0, '(Z)(Z)']);
    expect(await back('C1=CCCCCCC1')).toEqual([0, '(Z)']);
  });
  it('keeps the trans of a ring of eight that is written so, trans-cyclooctene', async () => {
    // (E in the SMILES, by IUPAC 2013, P-93.4.2; read back from the drawing)
    for (const smiles of ['C1/C=C/CCCCC1', 'OC1CC/C=C/CCC1', 'C1CCC/C=C/CC1']) {
      const [s] = await structures((await drawingOfMany([{ text: smiles, kind: 'smiles' }])).doc) as unknown as { smiles: string }[];
      expect(rdkit.get_mol(s.smiles)!.get_stereo_tags!(), smiles).toContain('(E)');
    }
  });
  it('is not marked where there is no choice', () => {
    for (const smiles of ['C/C=C/C', 'C/C=C/C=C', 'C/C=C/C=C(C)C', 'C/C=C/C=C/C', 'C/C=C/c1ccccc1', 'C/C=C/C=C=C']) expect(molblock(smiles), smiles).not.toMatch(/^ *\d+ +\d+  2  3/m);
  });
  it('is marked in a V3000 molfile too', () => {
    expect(molblock('C/C=C/C=CC[C@H](F)Cl |o1:7|')).toMatch(/^M {2}V30 \d+ 2 \d+ \d+ CFG=2$/m);
  });
});

describe('what else draws a SMILES', () => {
  const chem = { smilesToMol: async (s: string) => smilesMolblock(rdkit, s), molToSmiles: async () => null };
  it('a structure read from a picture', async () => {
    expect(crossed((await checkRead({ kind: 'smiles', smiles: 'CC=CC', note: '' } as Parameters<typeof checkRead>[0], new Doc().style, chem)).doc.contents())).toBe(1);
  });
  it('ink that is converted', () => {
    const doc = new Doc(), item = { kind: 'structure', smiles: 'CC=CC', marks: [1], note: '', sure: true } as InkThing['item'];
    doc.edit('Convert', () => drawThings(doc, [{ item, box: { x1: 0, y1: 0, x2: 40, y2: 40 }, molblock: molblock('CC=CC') }]));
    expect(crossed({ bonds: doc.bonds.values() })).toBe(1);
  });
  it('a picture made editable', () => {
    const p = { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(255) } as unknown as Parameters<typeof editableFromMolfile>[1];
    expect(crossed(editableFromMolfile(molblock('CC=CC'), p, 1, 'current' as Parameters<typeof editableFromMolfile>[3], new Doc().style, []).contents)).toBe(1);
  });
  it('a SMILES file converted in a batch', async () => {
    const { items } = await readBatchFile('list.smi', new TextEncoder().encode('CC=CC butene\nC/C=C/C trans\n'), { ...chem, style: new Doc().style } as unknown as BatchDeps);
    expect(items.map((i) => crossed(i.doc.contents()))).toEqual([1, 0]);
  });
});
