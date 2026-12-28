// @vitest-environment jsdom
//
// Coordinators #2235: Copy Reaction with a bond taken out of the selection, and repeat groups of a Marvin reaction with no arrow.
// One describe for each Fixed line of changes/c-copy-reaction-2235.md, in its order.
// (Plumbing tests with invented drawings: the atoms and bonds each command is given, no chemistry worked out.)

import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import type { Selection } from '../src/editor/editor';
import * as extract from '../src/io/extract-drawing';
import { readMrv, sceneToDoc } from '../src/io/chem-formats';
import { ACS_1996 } from '../src/style';
import { plainMeasure, reactionSteps, schemeItems } from '../src/chem/reaction';
import { repeatGroups } from '../src/chem/polymer';
import { speciesMolfiles, savedMolfile, toMolfile } from '../src/chem/molfile';
import { plainText } from '../src/richtext';
import { polymerForm } from '../src/chem/polymer-smiles';

const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
const part = (from: string, to: string) => { const at = main.indexOf(from); return main.slice(at, main.indexOf(to, at) + to.length); };

/** CH3–CH2–Cl and ethane, and the frame of a diagram round the first. */
const drawing = () => {
  const doc = new Doc(), ids: number[] = [];
  let frame = 0;
  doc.edit('new', () => {
    ([[0, 0, 6], [12, 7, 6], [24, 0, 17], [80, 0, 6], [92, 7, 6]] as const).forEach(([x, y, z]) => ids.push(doc.addAtom(x, y, z).id));
    for (const [i, j] of [[0, 1], [1, 2], [3, 4]]) doc.addBond(ids[i], ids[j], 1);
    frame = doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 34, y2: 17, frame: { atoms: ids.slice(0, 3), captions: [], arrows: [], shapes: [], padX: 7, padY: 7 } } as never).id;
  });
  return { doc, ids, frame, cl: doc.bondBetween(ids[1], ids[2])!.id, cc: doc.bondBetween(ids[0], ids[1])!.id };
};
/** The species Copy Reaction as RXN is given of a step from the first molecule to the second, with this selected: the atoms of each, and the bonds in its molfile. */
const species = async (doc: Doc, ids: number[], sel: Partial<Record<keyof Selection, number[]>>, first = ids.slice(0, 3)): Promise<[string, number[], number][]> => {
  const own = Object.fromEntries((['atoms', 'bonds', 'captions', 'arrows', 'shapes', 'leftOut'] as const).map((k) => [k, new Set(sel[k] ?? [])])) as unknown as Selection;
  const js = ts.transpileModule(`${part('const chemistryLeft = ', ';\n')}\n${part('async function stepSpecies(', '\n}\n')}`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const deps = {
    doc, editor: { sel: own }, speciesLeft: (extract as { speciesLeft?: unknown }).speciesLeft, structuresLeft: extract.structuresLeft, speciesMolfiles, toMolfile, savedMolfile, plainText, polymerForm, isPolymer: () => false, repeatGroups: () => [], hasWildcard: () => false,
    stepMembers: () => [{ role: 'Starting material', atoms: first, cap: null }, { role: 'Product', atoms: ids.slice(3), cap: null }],
    chem: { analyze: async (mols: unknown[]) => ({ results: mols.map(() => ({ formula: '', charge: 0, mw: 1, smiles: 'C' })) }) },
  };
  const run = new Function(...Object.keys(deps), `${js}; return stepSpecies;`)(...Object.values(deps)) as (...a: unknown[]) => Promise<{ role: string; atoms: number[]; molblock: string }[]>;
  const rows = await run({ step: {}, items: [], m: {} }, true, false, true, false, extract.withoutLeftOut(doc, own));
  return rows.map((x) => [x.role, x.atoms, Number(x.molblock.split('\n')[3].slice(3, 6))]);
};

describe('Copy Reaction with a molecule that a bond taken out of the selection cuts in two', () => {
  it('has each part as a molecule of its own', async () => {
    const { doc, ids, cl, cc } = drawing();
    expect(await species(doc, ids, { atoms: ids.slice(0, 3), bonds: [cc], leftOut: [cl] })).toEqual([['Starting material', ids.slice(0, 2), 1], ['Starting material', [ids[2]], 0], ['Product', ids.slice(3), 1]]);
    // (with nothing taken out, and with the part nothing is selected of left out as before)
    expect(await species(doc, ids, { atoms: ids, bonds: [cc, cl] })).toEqual([['Starting material', ids.slice(0, 3), 2], ['Product', ids.slice(3), 1]]);
    expect(await species(doc, ids, { atoms: ids.slice(0, 2), bonds: [cc], leftOut: [cl] })).toEqual([['Starting material', ids.slice(0, 2), 1], ['Product', ids.slice(3), 1]]);
    // (an ion pair, two structures, stays one species)
    expect((await species(doc, ids, { atoms: ids.slice(0, 3), bonds: [cc], leftOut: [cl] }, ids))[0]).toEqual(['Starting material', [...ids.slice(0, 2), ...ids.slice(3)], 2]);
  });
  it('but the two sides of a cut inside a repeat group stay one, with the group', async () => {
    // (hexane with (CH2)3 of it in brackets, and a bond inside them taken out)
    for (const count of ['n', '4']) {
      const doc = new Doc(), ids: number[] = [];
      doc.edit('new', () => {
        for (let i = 0; i < 6; i++) ids.push(doc.addAtom(i * 12, i % 2 ? 7 : 0, 6).id);
        ids.slice(1).forEach((id, i) => doc.addBond(ids[i], id, 1));
        ids.push(doc.addAtom(200, 0, 6).id);
        doc.addShape({ kind: 'bracket', x1: 18, y1: -10, x2: 54, y2: 17, pair: true, bracket: 'square', repeat: count } as never);
      });
      const inner = repeatGroups(doc).map((g) => g.inner.length);
      expect(inner, count).toEqual([3]);
      const cut = doc.bondBetween(ids[2], ids[3])!.id, sel = { atoms: new Set(ids), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>(), leftOut: new Set([cut]) };
      const from = extract.withoutLeftOut(doc, sel), left = extract.speciesLeft(doc, from, ids.slice(0, 6), sel.atoms);
      expect(left.map((x) => [...x.atoms].sort((a, b) => a - b)), count).toEqual([ids.slice(0, 6)]);
      // (a bond outside the brackets still makes two)
      const end = { ...sel, leftOut: new Set([doc.bondBetween(ids[0], ids[1])!.id]) };
      expect(extract.speciesLeft(doc, extract.withoutLeftOut(doc, end), ids.slice(0, 6), sel.atoms).map((x) => x.atoms.length).sort(), count).toEqual([1, 5]);
    }
  });
});

describe('Copy Reaction with a molecule selected by the frame round it', () => {
  it('has the molecule', async () => {
    const { doc, ids, frame, cl } = drawing();
    expect(await species(doc, ids, { atoms: ids.slice(3), shapes: [frame], leftOut: [cl] })).toEqual([['Starting material', ids.slice(0, 2), 1], ['Starting material', [ids[2]], 0], ['Product', ids.slice(3), 1]]);
  });
  it('and one nothing is selected of is whole', () => {
    const { doc, ids, cl } = drawing(), from = extract.withoutLeftOut(doc, { atoms: new Set(ids.slice(0, 2)), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(), leftOut: new Set([cl]) });
    expect(extract.speciesLeft(doc, from, ids, new Set()).map((x) => [x.from === doc, x.atoms])).toEqual([[false, [...ids.slice(0, 2), ...ids.slice(3)]]]);
    // (a drawing with the bond gone and no word of what was selected)
    const cut = new Doc();
    cut.edit('new', () => { for (const id of ids) cut.addAtom(0, 0, 6); });
    expect(extract.speciesLeft(doc, cut, ids, new Set(ids.slice(3))).map((x) => [x.from === doc, x.atoms])).toEqual([[false, [ids[3]]], [true, ids.slice(0, 3)], [false, [ids[4]]]]);
  });
});

describe('a Marvin reaction with no arrow', () => {
  it('has no other molecule inside the brackets of a repeat group', () => {
    // (a carbon chain drawn up and down at twice the size of the other molecules, with a group of two of its atoms in a group of four,
    // and a chloride after it: the place between them is by the smaller molecules' bonds)
    const chain = (id: string, n: number, up: boolean, size: number, more = ''): string => `<molecule molID="${id}"><atomArray>${Array.from({ length: n }, (_, i) => { const along = i * 1.33 * size, aside = (i % 2) * 0.77 * size; return `<atom id="a${i + 1}" elementType="C" x2="${up ? -aside : along}" y2="${up ? along : aside}"/>`; }).join('')}</atomArray><bondArray>${Array.from({ length: n - 1 }, (_, i) => `<bond atomRefs2="a${i + 1} a${i + 2}" order="1"/>`).join('')}</bondArray>${more}</molecule>`;
    const groups = '<molecule id="s1" molID="m3" role="MultipleSgroup" atomRefs="a3 a4" title="2"/><molecule id="s2" molID="m4" role="MultipleSgroup" atomRefs="a2 a3 a4 a5" title="3"/>';
    const chloride = '<molecule molID="m5"><atomArray><atom id="a1" elementType="Cl" x2="0" y2="0"/></atomArray></molecule>';
    for (const size of [1, 2]) {
      const scene = readMrv(`<cml><MDocument><MChemicalStruct><reaction><reactantList>${chain('m1', 6, true, size, groups)}${chloride}</reactantList><agentList>${chain('m6', 12, false, 1)}</agentList><productList>${chain('m7', 12, false, 1)}</productList></reaction></MChemicalStruct></MDocument></cml>`)!;
      const { doc } = sceneToDoc(scene, ACS_1996);
      expect(repeatGroups(doc).map((g) => g.inner.length).sort(), String(size)).toEqual([2, 4]);
    }
    // (the group's own molecule much larger than the rest: still a starting material of the step)
    for (const size of [4, 8]) {
      const { doc } = sceneToDoc(readMrv(`<cml><MDocument><MChemicalStruct><reaction><reactantList>${chain('m1', 6, false, size, groups)}</reactantList><productList>${chain('m6', 12, false, 1)}${chain('m7', 12, false, 1)}</productList></reaction></MChemicalStruct></MDocument></cml>`)!, ACS_1996);
      expect(reactionSteps(doc, schemeItems(doc, plainMeasure(doc))).map((x) => [x.roles.reactants.length, x.roles.products.length]), String(size)).toEqual([[1, 2]]);
    }
    // (and a molecule of the file that is in no reaction is put below it, not in the brackets)
    const { doc } = sceneToDoc(readMrv(`<cml><MDocument><MChemicalStruct><reaction><reactantList>${chain('m1', 6, false, 1, groups)}</reactantList><productList>${chain('m7', 12, false, 1)}</productList></reaction>${chloride.replace('x2="0" y2="0"', 'x2="3.4" y2="1.2"')}</MChemicalStruct></MDocument></cml>`)!, ACS_1996);
    const cl = [...doc.atoms.values()].find((x) => x.z === 17)!, others = [...doc.atoms.values()].filter((x) => x !== cl);
    expect(repeatGroups(doc).map((g) => g.inner.length).sort()).toEqual([2, 4]);
    expect(cl.y).toBeGreaterThan(Math.max(...others.map((x) => x.y)));
    // (nor among the conditions of a step of single atoms, whose arrow is right above it)
    const atom = (id: string, el: string, x: number) => `<molecule molID="${id}"><atomArray><atom id="a1" elementType="${el}" x2="${x}" y2="0"/></atomArray></molecule>`;
    const { doc: d } = sceneToDoc(readMrv(`<cml><MDocument><MChemicalStruct><reaction><reactantList>${atom('m1', 'Na', 0)}</reactantList><productList>${atom('m2', 'K', 0)}</productList></reaction>${chain('m3', 5, false, 1)}</MChemicalStruct></MDocument></cml>`)!, ACS_1996);
    expect(reactionSteps(d, schemeItems(d, plainMeasure(d))).map((x) => [x.roles.reactants.length, x.roles.products.length, x.roles.above.length + x.roles.below.length])).toEqual([[1, 1, 0]]);
    // (a larger molecule's brackets, drawn in, have the slant they have in one of the others' size)
    const slants = (size: number) => {
      const turned = chain('m1', 6, false, size, groups).replace(/x2="([^"]+)" y2="([^"]+)"/g, (_, x, y) => `x2="${(Number(x) - Number(y)) * Math.SQRT1_2}" y2="${(Number(x) + Number(y)) * Math.SQRT1_2}"`);
      const { doc: t } = sceneToDoc(readMrv(`<cml><MDocument><MChemicalStruct><reaction><reactantList>${turned}</reactantList><productList>${chain('m6', 12, false, 1)}${chain('m7', 12, false, 1)}</productList></reaction></MChemicalStruct></MDocument></cml>`)!, ACS_1996);
      return [...t.shapes.values()].map((x) => (Math.atan2(x.y2 - x.y1, x.x2 - x.x1) * 180) / Math.PI);
    };
    slants(1).forEach((x, i) => expect(slants(6)[i]).toBeCloseTo(x, 3));
  });
});
