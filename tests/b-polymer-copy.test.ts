// @vitest-environment jsdom
//
// Polymers copied and listed as SMILES, and an ion's charge typed after its bracket (coordinators #2199).

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { structureKeys, type AnalyzeMols } from '../src/chem/compound-numbers';
import { reactionSmiles } from '../src/chem/reaction-io';
import { smilesLine, type BatchDeps } from '../src/io/batch-convert';
import { setSmilesMaker, structureSmiles } from '../src/io/clipboard';
import { drawingSmilesWith } from '../src/io/office-options';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { WORD_ENDS, typingFormats } from '../src/text/chemtext';
import { respond } from '../src/worker/chem-respond';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
afterEach(() => { setSmilesMaker(null); });
const molToSmiles = async (molblock: string): Promise<string | null> => { const r = respond(RDKit, { type: 'molToSmiles', id: 1, molblock }); return r.type === 'molToSmiles' ? r.smiles : null; };
const analyze: AnalyzeMols = async (mols) => { const r = respond(RDKit, { type: 'analyze', id: 1, mols }); if (r.type !== 'analyze') throw new Error('no analysis'); return { results: r.results }; };

/** A zigzag chain of these labels (null: carbon) from `x0`, with brackets round atoms `from` to `to` labeled `label`. */
function chain(doc: Doc, labels: (string | null)[], brackets: [from: number, to: number, label: string][], x0 = 100, y0 = 100): Set<number> {
  let ids: number[] = [];
  doc.edit('Draw', () => {
    ids = labels.map((label, i) => doc.addAtom(x0 + i * 12.47, i % 2 ? y0 - 7.2 : y0, 6, label ? { label } : {}).id);
    for (let i = 1; i < ids.length; i++) doc.addBond(ids[i - 1], ids[i], 1);
    for (const [from, to, label] of brackets) {
      const [l, r] = bracketsAround({ x1: x0 + from * 12.47 - 6.2, y1: y0 - 16, x2: x0 + to * 12.47 + 6.2, y2: y0 + 8 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: label });
    }
  });
  return new Set(ids);
}
// (ChemAxon Extended SMILES: "Sg:n:<atoms>:<label>:ht" is a structural repeat unit. No source needed: the drawing written out by hand)
const PE = 'CCCC |Sg:n:1,2:n:ht|';
const polyethylene = (label = 'n') => { const doc = new Doc(); chain(doc, [null, null, null, null], [[1, 2, label]]); return doc; };

describe('a polymer, CH3–[CH2CH2]n–CH3, is never written as butane', () => {
  it('on the clipboard', async () => {
    setSmilesMaker(molToSmiles);
    expect(await structureSmiles(polyethylene())).toBe(PE);
    // (a count is drawn out: octane, no source needed)
    expect(await structureSmiles(polyethylene('3'))).toBe('CCCCCCCC');
  });
  it('in a picture’s alt text and a SMILES list', async () => {
    expect(await drawingSmilesWith(polyethylene(), molToSmiles)).toBe(PE);
    expect(await smilesLine({ doc: polyethylene(), name: 'PE' } as Parameters<typeof smilesLine>[0], { molToSmiles } as unknown as BatchDeps)).toBe(`${PE}\tPE`);
  });
  it('in a reaction SMILES, where its atoms are counted on', () => {
    // (no source needed: ethylene and two ends, the atoms counted by hand)
    expect(reactionSmiles({ reactants: ['C=C'], agents: ['C[C@H](N)O |&1:1|'], products: [PE] })).toBe('C=C>C[C@H](N)O>CCCC |&1:3,Sg:n:7,8:n:ht|');
  });
  it('in a copied scheme', async () => {
    setSmilesMaker(molToSmiles);
    const doc = new Doc();
    doc.edit('Draw', () => { const a = doc.addAtom(20, 100), b = doc.addAtom(32, 93); doc.addBond(a.id, b.id, 2); doc.addArrow({ tail: { x: 45, y: 97 }, head: { x: 85, y: 97 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 }); });
    chain(doc, [null, null, null, null], [[1, 2, 'n']]);
    // (no source needed: ethylene, C=C, before it has two atoms)
    expect(await structureSmiles(doc)).toBe('C=C>>CCCC |Sg:n:3,4:n:ht|');
  });
  it('in the keys of Same Structure, Same ID', async () => {
    const doc = new Doc(), of = (...a: Parameters<typeof chain> extends [Doc, ...infer R] ? R : never) => chain(doc, ...a);
    const all = [
      of([null, null, null, null], [], 100, 100), of([null, null, null, null], [[1, 2, 'n']], 100, 150), of([null, null, null, null], [[1, 2, 'm']], 100, 200), of([null, null, null, null], [[1, 2, '10–20']], 100, 250),
      of([null, null, null, 'O', null], [[1, 3, 'n']], 100, 300), of([null, 'O', null, null, null], [[1, 3, 'x']], 100, 350), of([null, null, null, 'O', null], [[2, 3, 'n']], 100, 400),
      of([null, null, 'O', null, null, null], [[1, 2, 'n'], [3, 4, 'm']], 100, 450), of([null, null, null, 'O', null, null], [[1, 2, 'm'], [3, 4, 'n']], 100, 500),
    ];
    const keys = await structureKeys(doc, all, analyze), [butane, pe, pm, range, peg, turned, other, block, blockTurned] = all.map((f) => keys.get([...f][0]));
    expect(new Set([butane, pe, range, peg, other, block]).size).toBe(6);
    expect(keys.size).toBe(all.reduce((n, f) => n + f.size, 0));
    expect([pm, turned, blockTurned]).toEqual([pe, peg, block]);
  });
});

/** The digits lowered as `t` is typed, a character at a time. */
const lowered = (t: string): string => {
  const down = new Set<number>();
  for (let i = 0; i < t.length; i++) if (WORD_ENDS.includes(t[i])) for (const e of typingFormats(t.slice(0, i + 1), i, (k) => ({ pos: down.has(k) ? 'sub' : 'base', italic: false }))) if (e.pos === 'sub') for (let k = e.start; k < e.end; k++) down.add(k);
  return [...t].map((c, i) => (down.has(i) ? '₀₁₂₃₄₅₆₇₈₉'[Number(c)] : c)).join('');
};

describe('a charge typed after a bracket', () => {
  it('is not lowered with the counts of the formula', () => {
    // (IUPAC Red Book 2005, IR-3.4 and IR-4.4.2.2: the charge follows the formula as a superscript)
    expect(['[SO4]2- ', '[SO4]2– ', '[Fe(CN)6]4-, ', '[PtCl4]2-.'].map(lowered)).toEqual(['[SO₄]2- ', '[SO₄]2– ', '[Fe(CN)₆]4-, ', '[PtCl₄]2-.']);
  });
  it('but the 2 of a dimer is, and counts with no sign after them', () => {
    expect(['[Rh(cod)Cl]2- ', '[Rh(cod)Cl]2 ', 'K4[Fe(CN)6] ', '[SO4]2 '].map(lowered)).toEqual(['[Rh(cod)Cl]₂- ', '[Rh(cod)Cl]₂ ', 'K₄[Fe(CN)₆] ', '[SO₄]₂ ']);
  });
});
