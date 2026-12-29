// @vitest-environment jsdom
//
// Polymers with many repeat groups, a polymer asked for its name, and ChemDraw drawings with a damaged place in Supporting
// Information (coordinators #2406).

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import ts from 'typescript';
import { structureKeys, type AnalyzeMols } from '../src/chem/compound-numbers';
import { lookUpProblem } from '../src/chem/engine-down';
import { drawnOutMolfile, toMolfile } from '../src/chem/molfile';
import { POLYMER_NAME, REPEAT_LEFT_NAME, repeatGroups } from '../src/chem/polymer';
import { plainMeasure } from '../src/chem/reaction';
import { setSmilesMaker, structureSmiles } from '../src/io/clipboard';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { drawingLabels, drawingStructures } from '../src/si/si-import-structures';
import { readCdxml } from '../src/si/ms-read';
import { respond } from '../src/worker/chem-respond';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
afterEach(() => { setSmilesMaker(null); });
const molToSmiles = async (molblock: string): Promise<string | null> => { const r = respond(RDKit, { type: 'molToSmiles', id: 1, molblock }); return r.type === 'molToSmiles' ? r.smiles : null; };
const analyze: AnalyzeMols = async (mols) => { const r = respond(RDKit, { type: 'analyze', id: 1, mols }); if (r.type !== 'analyze') throw new Error('no analysis'); return { results: r.results }; };

/** A block copolymer: a chain of these two-atom units between two methyls, with their brackets and atoms drawn in this order, from the left or the right. */
function blocks(units: string[], order: number[], turned = false, labels: string[] = units.map(() => 'n')): Doc {
  const doc = new Doc(), atoms = ['C', ...units.flatMap((u) => [...u]), 'C'], n = atoms.length;
  const x = (i: number) => 100 + (turned ? n - 1 - i : i) * 12.47, y = (i: number) => (i % 2 ? 92.8 : 100);
  doc.edit('Draw', () => {
    const Z: Record<string, number> = { C: 6, O: 8, N: 7, S: 16 };
    const ids: number[] = [];
    // (the atoms drawn in another order too: 0, 5, 10… round the chain)
    for (let k = 0; k < n; k++) { const i = order[0] ? (order[0] * 5 + k * 5) % n : k; ids[i] = doc.addAtom(x(i), y(i), Z[atoms[i]]).id; }
    for (let i = 1; i < n; i++) doc.addBond(ids[i - 1], ids[i], 1);
    for (const k of order) {
      const a = Math.min(x(1 + 2 * k), x(2 + 2 * k)), [l, r] = bracketsAround({ x1: a - 6.2, y1: 84, x2: a + 18.67, y2: 108 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: labels[k] });
    }
  });
  return doc;
}

describe('a polymer with five or more repeat groups', () => {
  const units = ['CC', 'OC', 'CC', 'SC', 'NC', 'CC'];
  const key = async (doc: Doc) => [...new Set((await structureKeys(doc, doc.fragments(), analyze)).values())];
  const drawn = (labels?: string[]) => [[0, 1, 2, 3, 4, 5], [5, 3, 1, 0, 2, 4], [2, 5, 0, 4, 1, 3]].map((order, i) => blocks(units, order, i === 1, labels));
  it('has one ID and one SMILES whatever order its atoms and brackets were drawn in', async () => {
    const keys = await Promise.all(drawn().map(key));
    expect(keys[0]).toHaveLength(1);
    expect(keys[1]).toEqual(keys[0]);
    expect(keys[2]).toEqual(keys[0]);
    setSmilesMaker(molToSmiles);
    const smiles = [];
    for (const doc of drawn()) smiles.push(await structureSmiles(doc));
    expect(smiles[0]).toContain('Sg:n:');
    expect(new Set(smiles).size).toBe(1);
  });
  it('has another ID where another of its units has a range of repeats', async () => {
    const at = (k: number) => units.map((_, i) => (i === k ? '5-10' : 'n'));
    const [a, b] = [drawn(at(0)), drawn(at(2))];
    const [ka, kb] = [await Promise.all(a.map(key)), await Promise.all(b.map(key))];
    expect(ka[1]).toEqual(ka[0]);
    expect(kb[2]).toEqual(kb[0]);
    expect(ka[0]).not.toEqual(kb[0]);
  });
  it('of all the same units has one ID too', async () => {
    const same = ['CC', 'CC', 'CC', 'CC', 'CC', 'CC'];
    expect(await key(blocks(same, [3, 0, 4, 1, 2, 5]))).toEqual(await key(blocks(same, [0, 1, 2, 3, 4, 5], true)));
  });
});

describe('a polymer has no name of its own and is no one compound to look up', () => {
  const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
  const run = <T>(start: string, name: string, deps: Record<string, unknown>): T => {
    const at = main.indexOf(start), js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
  };
  /** What Structure to Name says of CH3–[CH2CH2]–CH3 with this label at its brackets, and how many structures it asks the namer about. */
  const named = async (label: string): Promise<[said: string, asked: number]> => {
    const doc = blocks(['CC'], [0], false, [label]);
    let said = '', asked = 0;
    await run<() => Promise<void>>('async function structureToName(', 'structureToName', {
      chosenStructures: () => [new Set(doc.atoms.keys())], WHY: { name: '' }, flash: (t: string) => { said = t; }, chem: { ready: true, molToSmiles }, toMolfile, doc, nameSig: () => '',
      sameDrawing: () => ({ left: () => false }), namer: { ready: true }, scheduleAnalysis: () => {}, nameOf: async () => { asked++; return { kind: 'none', message: 'none' }; },
      editor: { measure: () => plainMeasure(doc), changed: () => {} }, weighInputs: (_d: Doc, f: Set<number>) => ({ atoms: [...f], ions: [] }), placeSpecies: () => [], drawnOutMolfile, repeatGroups, REPEAT_LEFT_NAME, POLYMER_NAME,
    })();
    return [said, asked];
  };
  it('in Structure to Name, where it got the name of one unit with its ends', async () => {
    for (const label of ['n', 'x', '10-20']) expect(await named(label), label).toEqual([POLYMER_NAME, 0]);
    // (a count is drawn out, and a charge or a dot at the brackets repeats nothing)
    for (const label of ['3', '•']) expect(await named(label), label).toEqual(['none', 1]);
  });
  it('in attached descriptors, Find CAS RN and Look Up on PubChem', async () => {
    const name = run<(ex: unknown, r: unknown) => Promise<string | null>>('async function descriptorName(', 'descriptorName', { nameKey: () => 'CCCC', namer: { ready: true }, flash: () => {}, nameOf: async () => ({ kind: 'found', name: 'butane' }) });
    expect(await name({ generic: [], molblock: '' }, { smiles: 'CCCC' })).toBe('butane');
    expect(await name({ generic: [], molblock: '' }, { smiles: 'CCCC', polymer: true })).toBeNull();
    expect(lookUpProblem({ ready: true }, { smiles: 'CCCC', polymer: true })).toMatch(/is a polymer/);
  });
});

describe('a ChemDraw drawing with a damaged place, in Supporting Information', () => {
  // (no source needed: ethanol drawn, with a number under it; the damaged ones have a word where a number should be)
  const cdxml = (box: string, place: string) => `<?xml version="1.0"?><CDXML><page id="1"><fragment id="2" BoundingBox="${box}"><n id="3" p="100 100"/><n id="4" p="${place}"/><n id="5" p="125 100" Element="8" NumHydrogens="1"/><b id="6" B="3" E="4"/><b id="7" B="4" E="5"/></fragment><t id="8" p="110 130" BoundingBox="108 122 114 130"><s face="1">7</s></t></page></CDXML>`;
  const files = { sound: cdxml('98 90 128 102', '112.5 92.8'), box: cdxml('98 oops 128 102', '112.5 92.8'), both: cdxml('98 oops 128 102', '112.5 oops') };
  it('is still found with its number by the import of an SI', () => {
    for (const [name, file] of Object.entries(files)) {
      expect(drawingLabels(file), name).toEqual(['7']);
      const found = drawingStructures(file, { molfileOf: () => 'mol' });
      expect(found.map((s) => s.label), name).toEqual(['7']);
      expect(found[0].box.every(Number.isFinite), name).toBe(true);
    }
  });
  it('is still found by Manuscript Check', async () => {
    for (const [name, file] of Object.entries(files)) {
      const { error, records } = await readCdxml('a.cdxml', new TextEncoder().encode(file));
      expect(error, name).toBeFalsy();
      expect(records.map((r) => r.id), name).toEqual(['7']);
    }
  });
});
