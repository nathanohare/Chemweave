// @vitest-environment jsdom
// File syntax follows BIOVIA CTfile Formats 2020, V2000 and V3000 connection tables and RXN files.
import { afterEach, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { chiralPrefs, isChiralFlag } from '../src/chem/chiral-flag';
import { groupsAsInMolblock, parseRxn, rxnBlock, rxnBlockV3000 } from '../src/chem/reaction-io';
import {
  addMolfile, countQueries, molfileQueryNotes, readChemDoodleJson, readMolfile, readRxnFile,
  readScene, sceneToDoc, writeMolFile, writeSdfFile, type QueryCounts,
} from '../src/io/chem-formats';

const v2 = [
  'M  END', '  Example', 'M  END in a comment',
  '  1  0  0  0  0  0  0  0  0  0999 V2000',
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  'M  END', '',
].join('\n');

const v3 = (body: string[]) => [
  'Example', '  Example', '', '  0  0  0     0  0            999 V3000',
  ...['BEGIN CTAB', ...body, 'END CTAB'].map((s) => 'M  V30 ' + s), 'M  END', '',
].join('\n');

const one = v3(['COUNTS 1 0 0 0 0', 'BEGIN ATOM', '1 C 0 0 0 0', 'END ATOM']);
const previous = chiralPrefs.unflagged;
afterEach(() => { chiralPrefs.unflagged = previous; });

describe('reaction records', () => {
  it('skips all three header lines when finding the end of a molecule', () => {
    const text = rxnBlock({ reactants: [v2], products: [v2], agents: [] });
    expect(parseRxn(text)?.reactants[0]).toBe(v2);
    expect(readRxnFile(text)?.mols).toHaveLength(2);
  });

  it.each([false, true])('rejects uncounted molecules, V3000 %s', (v3000) => {
    const m = v3000 ? one : v2;
    const write = v3000 ? rxnBlockV3000 : rxnBlock;
    // (V2000 has no reactant and product blocks, so only a stated agent count tells an extra product from an agent)
    const valid = write({ reactants: [m], products: [m, m], agents: [] }).replace('\n  1  2\n', '\n  1  2  0\n');
    const bad = valid.replace(v3000 ? 'COUNTS 1 2' : '\n  1  2  0\n', v3000 ? 'COUNTS 1 1' : '\n  1  1  0\n');
    expect(bad).not.toBe(valid);
    expect(readRxnFile(valid)?.mols).toHaveLength(3);
    expect(parseRxn(bad)).toBeNull();
    expect(readRxnFile(bad)).toBeNull();
  });

  it.each([false, true])('still opens the first of several reactions in one file, V3000 %s', (v3000) => {
    const m = v3000 ? one : v2;
    const text = (v3000 ? rxnBlockV3000 : rxnBlock)({ reactants: [m], products: [m], agents: [] });
    for (const file of [text + text, text + '$RFMT\n' + text]) {
      expect(readRxnFile(file)?.mols.map((x) => x.role)).toEqual(['reactant', 'product']);
      expect(parseRxn(file)?.products).toHaveLength(1);
    }
  });

  it.each([false, true])('opens molecules past the counts as agents where no agent count is given, V3000 %s', (v3000) => {
    const m = v3000 ? one : v2;
    const full = (v3000 ? rxnBlockV3000 : rxnBlock)({ reactants: [m], products: [m], agents: [m] });
    const file = full.replace(v3000 ? 'COUNTS 1 1 1' : '\n  1  1  1\n', v3000 ? 'COUNTS 1 1' : '\n  1  1\n');
    expect(file).not.toBe(full);
    expect(readRxnFile(file)?.mols.map((x) => x.role)).toEqual(['reactant', 'product', 'agent']);
    const parts = parseRxn(file);
    expect([parts?.reactants.length, parts?.products.length, parts?.agents.length]).toEqual([1, 1, 1]);
  });

  it.each(['$RXN of the day', '$MFMT', '$RFMT 2'])('opens a reaction named %s', (name) => {
    for (const v3000 of [false, true]) {
      const m = v3000 ? one : v2;
      const file = (v3000 ? rxnBlockV3000 : rxnBlock)({ reactants: [m], products: [m], agents: [] }, name);
      expect(readRxnFile(file)?.mols, `V3000 ${v3000}`).toHaveLength(2);
      expect(parseRxn(file)?.products, `V3000 ${v3000}`).toHaveLength(1);
    }
  });

  it('keeps a stereo collection wrapped before trailing spaces', () => {
    const mb = v3(['COUNTS 1 0 0 0 0', 'BEGIN ATOM', '1 C 0 0 0 0', 'END ATOM',
      'BEGIN COLLECTION', 'MDLV30/STERAC7 ATOMS=(1-  ', ' 1)', 'END COLLECTION']);
    // The group number and coordinate are arbitrary values in a synthetic record.
    expect(groupsAsInMolblock('C |&1:0|', 'C |(0,0,)|', mb)).toBe('C |&7:0|');
  });
});

describe('queries before abbreviation contraction', () => {
  const mb = v3(['COUNTS 3 2 1 0 0', 'BEGIN ATOM', '1 C 0 0 0 0',
    '2 [O,S] 1 0 0 0 SUBST=2', '3 C 2 0 0 0', 'END ATOM',
    'BEGIN BOND', '1 1 1 2', '2 5 2 3', 'END BOND',
    'BEGIN SGROUP', '1 SUP 0 ATOMS=(2 2 3) LABEL=OMe', 'END SGROUP']);

  it('reports the original atom list, atom property and query bond on open and paste', () => {
    const expected = { queryAtoms: 1, queryProps: 1, queryBonds: 1 };
    expect(readScene('mol', mb)).toMatchObject(expected);
    expect(molfileQueryNotes([mb])).toHaveLength(3);
    expect(countQueries(readMolfile(mb)!, {})).toEqual(expected);
    expect(countQueries(readMolfile(mb, { keepSup: true })!, {})).toEqual(expected);
    const doc = new Doc(), query: QueryCounts = {};
    doc.edit('Paste', () => addMolfile(doc, mb, 0, 0, { fromFile: true, query }));
    expect(query).toEqual(expected);
    // (a group with a query in it is drawn out, so the query isn't hidden in a name)
    expect(doc.atoms.size).toBe(3);
  });

  it('counts multiple V2000 constraints on one atom only once', () => {
    const text = v2.replace(/\nM  END\n$/, '\nM  SUB  1   1   2\nM  UNS  1   1   1\nM  RBC  1   1  -1\nM  END\n');
    expect(countQueries(readMolfile(text)!, {})).toEqual({ queryProps: 1 });
    expect(countQueries(readMolfile(v2)!, {})).toEqual({});
  });

  it.each([[42, 'hhh'], [45, 'bbb'], [51, 'HHH']])('counts the V2000 atom query field at column %s (%s)', (at) => {
    // BIOVIA CTfile Formats 2020, V2000 atom block
    const atom = v2.split('\n')[4], asked = atom.slice(0, at) + '  1' + atom.slice(at + 3);
    expect(countQueries(readMolfile(v2.replace(atom, asked))!, {})).toEqual({ queryProps: 1 });
  });
});

it('keeps noncanonical R-group numbers as distinct aliases in MOL and SD', () => {
  const doc = new Doc();
  const labels = ['R0', 'R01', 'R1', 'R9007199254740993'];
  doc.bulk(() => labels.forEach((label, i) => doc.addAtom(i * 40, 0, 6, { label })));
  for (const v3000 of [false, true]) {
    const saved = writeMolFile(doc, '', { v3000 }).text;
    expect(readMolfile(saved)?.atoms.map((a) => a.sym)).toEqual(labels);
    const sd = readScene('sdf', writeSdfFile(doc, { v3000 }).text)!;
    expect(sd.mols.flatMap((m) => m.atoms.map((a) => a.sym)).sort()).toEqual([...labels].sort());
  }
});

it.each([1, 1.5, 2, 3, 0.5])('uses the stereo-bearing orders for ChemDoodle wedges on %s bonds', (o) => {
  chiralPrefs.unflagged = 'absolute';
  const text = JSON.stringify({ m: [{ a: [{ x: 0, y: 0 }, { x: 20, y: 0 }], b: [{ b: 0, e: 1, o, s: 'protruding' }] }] });
  const scene = readChemDoodleJson(text)!;
  const flags = () => [...sceneToDoc(scene, new Doc().style, null, { fromFile: true }).doc.shapes.values()]
    .filter(isChiralFlag).map((s) => s.symbol);
  expect(flags()).toEqual(o === 1 || o === 1.5 ? ['Racemic'] : []);
  scene.mols[0].chiral = true;
  expect(flags()).toEqual(o === 1 || o === 1.5 ? ['Absolute'] : []);
});
