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
import { drawnOutMolfile, haptoJoins, toMolfile } from '../src/chem/molfile';
import { expandNumbered, movedCuts, POLYMER_NAME, REPEAT_LEFT_NAME, repeatGroups, speciesDrawnOut, unitMissText, unitOf } from '../src/chem/polymer';
import { plainMeasure } from '../src/chem/reaction';
import { drawingMolfileToKeep, keptPolymer } from '../src/io/chem-formats';
import { setSmilesMaker, structureSmiles } from '../src/io/clipboard';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { drawingLabels, drawingStructures } from '../src/si/si-import-structures';
import { readCdxml } from '../src/si/ms-read';
import { withLeftUnits } from '../src/ui/analysis-panel';
import { respond } from '../src/worker/chem-respond';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
afterEach(() => { setSmilesMaker(null); });
const molToSmiles = async (molblock: string): Promise<string | null> => { const r = respond(RDKit, { type: 'molToSmiles', id: 1, molblock }); return r.type === 'molToSmiles' ? r.smiles : null; };
const analyze: AnalyzeMols = async (mols) => { const r = respond(RDKit, { type: 'analyze', id: 1, mols }); if (r.type !== 'analyze') throw new Error('no analysis'); return { results: r.results }; };

/** A block copolymer: a chain of these units between two methyls, with their brackets and atoms drawn in this order, from the left or the right. */
function blocks(units: string[], order: number[], turned = false, labels: string[] = units.map(() => 'n')): Doc {
  const doc = new Doc(), atoms = ['C', ...units.flatMap((u) => [...u]), 'C'], n = atoms.length;
  const start = units.map((_, k) => 1 + units.slice(0, k).join('').length);
  const x = (i: number) => 100 + (turned ? n - 1 - i : i) * 12.47, y = (i: number) => (i % 2 ? 92.8 : 100);
  doc.edit('Draw', () => {
    const Z: Record<string, number> = { C: 6, O: 8, N: 7, S: 16 };
    const ids: number[] = [];
    // (the atoms drawn in another order too: 0, 5, 10… round the chain)
    for (let k = 0; k < n; k++) { const i = order[0] && n % 5 ? (order[0] * 5 + k * 5) % n : k; ids[i] = doc.addAtom(x(i), y(i), Z[atoms[i]]).id; }
    for (let i = 1; i < n; i++) doc.addBond(ids[i - 1], ids[i], 1);
    for (const k of order) {
      const p = x(start[k]), q = x(start[k] + units[k].length - 1), [l, r] = bracketsAround({ x1: Math.min(p, q) - 6.2, y1: 84, x2: Math.max(p, q) + 6.2, y2: 108 }, 'square');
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
  it('that reads the same from both ends, but for its labels or the lengths of its units, has one ID and one SMILES', async () => {
    const shuffled = (n: number) => Array.from({ length: n }, (_, i) => i).sort((a, b) => (a * 7 + 3) % n - (b * 7 + 3) % n || a - b);
    const mirror = ['CC', 'CO', 'CC', 'CC', 'OC', 'CC'];
    const cases: [of: string[], labels: string[]][] = [
      [mirror, mirror.map((_, i) => (i === 1 ? '5-10' : 'n'))], [new Array<string>(6).fill('CC'), Array.from({ length: 6 }, (_, i) => (i === 1 ? '5-10' : 'n'))],
      [['CC', 'CCC', 'CCC', 'CC', 'CC'], new Array<string>(5).fill('n')], [['CC', 'CCC', 'CC', 'CC', 'CCC', 'CCC'], new Array<string>(6).fill('n')],
      [Array.from({ length: 30 }, (_, i) => (i % 3 ? 'CC' : 'CO')), new Array<string>(30).fill('n')],
    ];
    setSmilesMaker(molToSmiles);
    for (const [of, labels] of cases) {
      const n = of.length, docs = () => [blocks(of, shuffled(n), false, labels), blocks(of, shuffled(n).reverse(), true, labels), blocks(of, Array.from({ length: n }, (_, i) => i), true, labels)];
      const keys = await Promise.all(docs().map(key)), smiles: string[] = [];
      for (const doc of docs()) smiles.push(await structureSmiles(doc));
      expect(keys[0], of.join()).toHaveLength(1);
      expect(new Set(keys.map(String)).size, `ID of ${of.join()}`).toBe(1);
      expect(new Set(smiles).size, `SMILES of ${of.join()}`).toBe(1);
    }
    // (and the range on another unit is another polymer)
    expect(await key(blocks(mirror, [0, 1, 2, 3, 4, 5], false, mirror.map((_, i) => (i === 1 ? '5-10' : 'n'))))).not.toEqual(await key(blocks(mirror, [0, 1, 2, 3, 4, 5], false, mirror.map((_, i) => (i === 2 ? '5-10' : 'n')))));
  });
  it('asks for each SMILES in the one way, whichever place it has among those asked for', async () => {
    const more: unknown[] = [];
    setSmilesMaker((mol, ...rest) => { more.push(...rest); return molToSmiles(mol); });
    await structureSmiles(blocks(units, [0, 1, 2, 3, 4, 5]));
    expect(new Set(more).size).toBeLessThan(2);
  });
  it('has no ID, rather than one that goes by how it was drawn, while the engine gives no answer', async () => {
    let calls = 0;
    const doc = blocks(units, [0, 1, 2, 3, 4, 5]);
    expect((await structureKeys(doc, doc.fragments(), async (mols) => { if (!calls++) throw new Error('stopped'); return analyze(mols); })).size).toBe(0);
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
  /** These functions of main.ts, with what they need. */
  const several = <T>(names: string[], deps: Record<string, unknown>): T => {
    const text = names.map((n) => { const plain = main.indexOf(`\nfunction ${n}(`), at = plain < 0 ? main.indexOf(`\nasync function ${n}(`) : plain; return main.slice(at, main.indexOf('\n}\n', at) + 2); }).join('\n');
    return new Function(...Object.keys(deps), `${ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText}; return { ${names.join()} };`)(...Object.values(deps)) as T;
  };
  it('in attached descriptors, Find CAS RN and Look Up on PubChem', async () => {
    for (const [label, name, key, said] of [['n', null, null, /is a polymer/], ['10-20', null, null, /is a polymer/], ['3', 'a name', 'CCCCCCCC', /^$/]] as const) {
      const doc = blocks(['CC'], [0], false, [label]);
      let flashed = '';
      const run = several<{ weighed: (f: Set<number>) => Promise<object>; descriptorName: (w: object) => Promise<string | null>; chosenLookup: (f: Set<number>) => Promise<string | null> }>(['analysisExport', 'withUnits', 'weighed', 'descriptorName', 'chosenLookup'], {
        doc, editor: { measure: () => plainMeasure(doc) }, chem: { ready: true, analyze, fragments: async (molblock: string, cuts: unknown, joins: unknown) => { const got = respond(RDKit, { type: 'fragments', id: 1, molblock, cuts, joins } as never); return got.type === 'fragments' ? got.results : null; } },
        weighInputs: (_d: Doc, f: Set<number>) => ({ atoms: f, ions: [], groups: repeatGroups(doc) }), placeSpecies: () => [], genericNames: () => [], expandNumbered, toMolfile, speciesDrawnOut, movedCuts, haptoJoins, unitOf, withLeftUnits, unitMissText,
        nameKey: () => 'key', namer: { ready: true }, flash: (t: string) => { flashed = t; }, nameOf: async () => ({ kind: 'found', name: 'a name' }),
        sameDrawing: () => ({ left: () => false }), addLookups: async () => {}, lookupOf: (r: { smiles: string }) => r.smiles, lookUpProblem,
      });
      const f = new Set(doc.atoms.keys());
      expect(await run.descriptorName(await run.weighed(f)), label).toBe(name);
      expect(await run.chosenLookup(f), label).toBe(key);
      expect(flashed, label).toMatch(said);
    }
  });
  it('in an SI project, by the molfile kept in it', () => {
    const style = new Doc().style, kept = (label: string) => { const d = blocks(['CC'], [0], false, [label]); return drawingMolfileToKeep(d); };
    for (const [label, is] of [['n', true], ['10-20', true], ['3', false]] as const) expect(keptPolymer(kept(label), style), label).toBe(is);
    expect(keptPolymer('', style)).toBe(false);
    // (another program's molfile too)
    expect(keptPolymer(kept('n').split('\n').map((l, i) => (i === 1 ? '  Other   01012600002D' : l)).join('\n'), style)).toBe(true);
    // (its facts keep the key they are compared by in Manuscript Check, and Name from PubChem stops before it asks)
    expect(main).toMatch(/keptPolymer\(mols\[i\], style\) \? \{ \.\.\.f, polymer: true \}/);
    const si = readFileSync(join(__dirname, '..', 'src/ui/si-mode.ts'), 'utf8'), body = si.slice(si.indexOf('private async nameFromPubChem('));
    expect(body.indexOf('if (facts.polymer)')).toBeGreaterThan(0);
    expect(body.indexOf('if (facts.polymer)')).toBeLessThan(body.indexOf('lookupName('));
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
