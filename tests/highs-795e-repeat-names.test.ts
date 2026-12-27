// @vitest-environment jsdom
//
// The other SMILES and names made of a drawing draw numbered repeat groups out too, as Copy as
// SMILES does: a picture's alt text in Word and PowerPoint (and the command line's Office files),
// the keys Number Compounds and Add ID Label give "the same structure, the same ID" by, Structure to
// Name, the Assistant's selected structures, Find in Files' structure search, and an SI compound's
// SMILES and name. CH3–[CH2CH2]3–CH3 is n-octane there, never the n-butane its drawn atoms alone
// are; a group too large to draw out gives no SMILES, key or name (one unit's would be another
// compound).
//
// Sources: n-octane, SMILES CCCCCCCC (PubChem CID 356); n-butane, SMILES CCCC (PubChem CID 7843).

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { REPEAT_ATOM_CAP } from '../src/chem/polymer';
import { drawingSmilesWith } from '../src/io/office-options';
import { structureKeys } from '../src/chem/compound-numbers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOfMol = async (mb: string): Promise<string | null> => { const m = RDKit.get_mol(mb); try { return m.get_smiles() as string; } finally { m.delete(); } };
const analyze = async (mols: { molblock: string }[]) => ({ results: await Promise.all(mols.map(async (m) => ({ smiles: (await smilesOfMol(m.molblock)) ?? undefined }))) });

/** CH3–[CH2–CH2]–CH3 with brackets round the middle two carbons, labelled `label`. */
function butane(label: string): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
    for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
    const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
    doc.addShape(l);
    doc.addShape({ ...r, repeat: label });
  });
  return doc;
}

/** A plain chain of `n` carbons, drawn atom by atom. */
function chain(n: number, doc = new Doc(), x0 = 0): Doc {
  doc.edit('d', () => {
    const a = Array.from({ length: n }, (_, i) => doc.addAtom(x0 + i * 12.47, i % 2 ? 92.8 : 100));
    for (let i = 0; i < n - 1; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
  });
  return doc;
}

describe('names, alt text and compound keys draw numbered repeat groups out', () => {
  it('a picture\'s alt text in Word and PowerPoint: CH3-[CH2CH2]3-CH3 is n-octane; too large to draw out, none', async () => {
    // n-octane: PubChem CID 356
    expect(await drawingSmilesWith(butane('3'), smilesOfMol)).toBe('CCCCCCCC');
    expect(await drawingSmilesWith(butane(String(REPEAT_ATOM_CAP)), smilesOfMol)).toBeNull();
  });

  it('Number Compounds keys CH3-[CH2CH2]3-CH3 as n-octane, not as n-butane; too large to draw out, no key', async () => {
    const doc = butane('3');
    const bracketed = new Set(doc.atoms.keys());
    chain(8, doc, 500);
    chain(4, doc, 800);
    const frags = doc.fragments();
    const keys = await structureKeys(doc, frags, analyze);
    const keyOf = (f: Set<number>) => keys.get([...f][0]);
    const octane = frags.find((f) => f.size === 8)!;
    const butaneDrawn = frags.find((f) => f.size === 4 && !f.has([...bracketed][0]))!;
    // n-octane (PubChem CID 356), the same ID as an n-octane drawn out
    expect(keyOf(bracketed)).toBe('CCCCCCCC');
    expect(keyOf(bracketed)).toBe(keyOf(octane));
    // n-butane (PubChem CID 7843) is another compound
    expect(keyOf(butaneDrawn)).toBe('CCCC');
    const big = butane(String(REPEAT_ATOM_CAP));
    expect((await structureKeys(big, big.fragments(), analyze)).size).toBe(0);
  });

  it('Structure to Name, the Assistant, Find in Files and the SI\'s SMILES and name draw the groups out', () => {
    // main.ts runs the whole app when imported: what these paths do is read from its source
    const main = readFileSync(join(__dirname, '..', 'src', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
    const body = (start: string, end: string) => { const i = main.indexOf(start); expect(i).toBeGreaterThan(-1); return main.slice(i, main.indexOf(end, i)); };
    const toName = body('async function structureToName(', 'todo.push(');
    expect(toName).toMatch(/drawnOutMolfile\(doc, salt\.atoms, \{ species: placeSpecies\(doc, salt\.ions, m0\), enhanced: true \}\)/);
    expect(toName).toMatch(/ex\.repeatLeft\) \{ skip\(REPEAT_LEFT_NAME\); continue;/);
    // (with its stereo groups, enhanced: true, and its grouped ions: assistantSmilesEach, run in tests/a-structure-1166.test.ts)
    const assistant = body('const smilesOf = (frags: Set<number>[], from = doc)', ';\n');
    expect(assistant).toMatch(/structuresSmiles\(from, frags, /);
    const each = readFileSync(join(__dirname, '..', 'src', 'chem', 'assistant-smiles.ts'), 'utf8').replace(/\r\n/g, '\n');
    expect(each).toMatch(/export async function structuresSmiles\([\s\S]{0,600}await assistantSmilesEach\(/);
    expect(each).toMatch(/drawnOutMolfile\(d, sets\[i\], \{ species: placeSpecies\(d, ions, m\), enhanced: true \}\)/);
    expect(each).toMatch(/ex\.repeatLeft \? null/);
    const find = body('toSmiles: async (text) => {', 'deps: {');
    expect(find).toMatch(/drawnOutMolfile\(d, d\.atoms\.keys\(\), \{ enhanced: true \}\)/);
    expect(find).toMatch(/repeatLeft\) return \{ error: REPEAT_LEFT_SMILES \}/);
    expect(main).toMatch(/smiles: async \(mol\) => \(keptNumberedLeft\(mol, siStyleNow\(\)\) \? null : chem\.molToSmiles/);
    expect(body('nameStructure: async (kept) => {', 'engineMolfileOf(kept')).toMatch(/keptNumberedLeft\(kept, siStyleNow\(\)\)\) return \{ ok: false, message: REPEAT_LEFT_NAME \}/);
  });
});
