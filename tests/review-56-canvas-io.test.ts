// @vitest-environment jsdom
//
// The rest of the Opus/Sonnet 5.6 review of the Canvas editor, diagrams and schemes: what a paste brings
// in, an energy diagram edited by hand, a Smart Scheme species replaced, and what files and messages say.
// Every molfile and drawing is built here, of textbook compounds.

import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { Doc, type Contents } from '../src/model';
import { bracketsAround, shapeBox } from '../src/objects';
import { plainMeasure } from '../src/chem/reaction';
import { POINTS } from '../src/editor/arrange';
import { refitChangedFrames, refitFrames } from '../src/editor/frames';
import { ENERGY_DEFAULTS, plotFromBox, putEnergy, type EnergyData } from '../src/design/energy';
import { holderToSlotText, makeSmart, readSmart, setSlotStructure, slotName, slotToHolder } from '../src/chem/smart-scheme';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { savedMolfile, speciesMolfiles, toMolfile } from '../src/chem/molfile';
import { structures } from '../src/cli/ops';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { addMolfile, drawnLeftOut, molNoteSentences, queryNotes, queryNoteText } from '../src/io/chem-formats';
import { addMolfileRow, pastedRecords, pastedRecordsNote } from '../src/io/sd-paste';
import { flatten3D, flattenNote, is3D } from '../src/io/molfile-3d';
import { molfileOrSmiles, ownMolfile } from '../src/chem/text-molfile';
import { reactionSmiles, rxnBlock, rxnBlockV3000 } from '../src/chem/reaction-io';
import { plainText } from '../src/richtext';
import { polymerForm } from '../src/chem/polymer-smiles';
import { structureDoc } from '../src/sheet/structure-doc';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';
import { respond } from '../src/worker/chem-respond';
import { polymersInOneUnit } from '../src/chem/polymer-smiles';

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
/** The app's chemistry engine, answered here directly. */
const chem = { ready: true, smilesToMol: async () => null, flatten3D: async (molblock: string) => (respond(RDKit, { type: 'flatten3D', id: 1, molblock }) as { molblock: string | null }).molblock };

const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** The text of a top-level function of main.ts, to its closing brace. */
function mainBody(start: string): string {
  const at = mainText.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return mainText.slice(at, mainText.indexOf('\n}\n', at) + 2);
}
/** Functions of main.ts made runnable, with what they use from the rest of the app passed in. */
function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}

function editor(): { doc: Doc; ed: any } {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'getTransform' ? () => new DOMMatrix()
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
      : noop),
    set: () => true,
  });
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => unknown };
  const was = proto.getContext;
  proto.getContext = () => ctx;
  window.requestAnimationFrame = () => 0;
  const doc = new Doc();
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  onTestFinished(() => { proto.getContext = was; host.remove(); });
  return { doc, ed: new Editor(doc, new Renderer(scene, overlay), host) };
}

const L = 14.4;
/** CH3-[CH2]4-CH3 as this program's own molfile, its repeat group and brackets in it (Copy as Molfile Text). */
function hexaneMolfile(): string {
  const doc = new Doc();
  let a: number[] = [];
  doc.edit('build', () => {
    a = [0, 1, 2].map((i) => doc.addAtom(i * L, 0, 6).id);
    doc.addBond(a[0], a[1], 1); doc.addBond(a[1], a[2], 1);
    const [l, r] = bracketsAround({ x1: L - 5, y1: -6, x2: L + 5, y2: 6 }, 'square');
    doc.addShape(l); doc.addShape({ ...r, repeat: '4' });
  });
  return savedMolfile(doc, a, 'Hexane').molblock;
}
const read = async (doc: Doc) => (await structures(doc)).map((s) => `${s.formula} ${s.smiles}`);
// hexane: C6H14, SMILES CCCCCC (PubChem CID 8058)
const HEXANE = 'C6H14 CCCCCC';

/** (S)-Alanine as a 3-D molfile, its configuration in the coordinates only: N, COOH, CH3 counterclockwise seen with H away, S by the CIP rules. */
const ALANINE_3D = ['alanine', '  test              3D', '', '  7  6  0  0  0  0  0  0  0  0999 V2000',
  ...([[0, 0, 0, 'C'], [0, 0, -1.09, 'H'], [0, 1.45, 0.5, 'N'], [-1.3, -0.75, 0.5, 'C'], [-2.5, -0.3, 0.6, 'O'], [-1.2, -2, 0.4, 'O'], [1.3, -0.75, 0.5, 'C']] as [number, number, number, string][])
    .map(([x, y, z, s]) => `${[x, y, z].map((v) => v.toFixed(4).padStart(10)).join('')} ${s}   0  0  0  0  0  0  0  0  0  0  0  0`),
  ...[[1, 2, 1], [1, 3, 1], [1, 4, 1], [4, 5, 2], [4, 6, 1], [1, 7, 1]].map((b) => `${b.map((v) => String(v).padStart(3)).join('')}  0`), 'M  END', ''].join('\n');

const here = () => ({ left: () => false });

describe('a structure put on the Canvas with a repeat group (V01-35)', () => {
  function pasteInto(doc: Doc, ed: any, said: string[]) {
    const selectNewAtoms = runnable<(ids: number[], brackets?: number[]) => void>(mainBody('function selectNewAtoms('), 'selectNewAtoms', { editor: ed, doc });
    return { selectNewAtoms, paste: runnable<(t: string) => Promise<boolean>>(mainBody('async function pasteChemistry('), 'pasteChemistry', {
      chem, engineDownText: () => '', pastePoint: () => ({ x: 100, y: 100 }), isRxn: () => false, isReactionSmiles: () => false, pasteReaction: async () => true, sameDrawing: here,
      pastedRecords, pastedRecordsNote, is3D, flatten3D, flattenNote, cxSmiles: () => null, cxSmilesLeftOut: () => [], Doc, addMolfile, askStereoGroups: async () => 'renumber',
      addMolfileRow, doc, editor: ed, selectNewAtoms, queryNotes, keepPasteInside: async () => {}, placingPage: () => undefined, flash: (m: string) => said.push(m),
    }) };
  }
  it('pasted as molfile text keeps its brackets round it, on an empty page and beside its first copy, each paste one step of Undo', async () => {
    const { doc, ed } = editor();
    const { paste } = pasteInto(doc, ed, []);
    expect(await paste(hexaneMolfile())).toBe(true);
    expect(await read(doc)).toEqual([HEXANE]);
    // (the brackets are picked with it, so a drag straight after the paste moves both)
    expect([...ed.sel.shapes].sort()).toEqual([...doc.shapes.keys()].sort());
    ed.nudge(15, 10);
    expect(await read(doc)).toEqual([HEXANE]);
    expect(await paste(hexaneMolfile())).toBe(true);
    expect(await read(doc)).toEqual([HEXANE, HEXANE]);
    expect(doc.shapes.size).toBe(4);
    doc.undo();
    expect(await read(doc)).toEqual([HEXANE]);
    doc.undo(); doc.undo();
    expect(doc.atoms.size + doc.shapes.size).toBe(0);
  });

  function nameWindow(doc: Doc, ed: any, said: string[]) {
    const at = mainText.indexOf('const nameDialog = new NameDialog(');
    const cb = mainText.slice(mainText.indexOf('(', at) + 1, mainText.indexOf('}, () => !namesReady);', at) + 1);
    const { selectNewAtoms } = pasteInto(doc, ed, said);
    return runnable<(name: string, closed: () => boolean) => Promise<unknown>>(`${mainBody('function addNamed(')}\nconst nameCallback = ${cb};`, 'nameCallback', {
      doc, Doc, addMolfile, queryNoteText, molfileOrSmiles, ownMolfile, is3D, flatten3D, flattenNote, sameDrawing: here, chem, cxLeftOutNote: () => '',
      nameToMolfile: async () => ({ error: 'no' }), pasteCentre: () => ({ x: 100, y: 100 }), editor: ed, placingPage: () => undefined, selectNewAtoms, flash: (m: string) => said.push(m),
    });
  }
  it('from Structure from Name or SMILES keeps its brackets round it too', async () => {
    const { doc, ed } = editor();
    const run = nameWindow(doc, ed, []);
    expect(await run(hexaneMolfile(), () => false)).toBeNull();
    expect(await run(hexaneMolfile(), () => false)).toBeNull();
    expect(await read(doc)).toEqual([HEXANE, HEXANE]);
  });
  it('a 3-D molfile typed into Structure from Name or SMILES is laid out flat with its stereocenter', async () => {
    const { doc, ed } = editor();
    expect(await nameWindow(doc, ed, [])(ALANINE_3D, () => false)).toBeNull();
    // (S)-alanine, C[C@H](N)C(=O)O (L-alanine, PubChem CID 5950)
    expect((await structures(doc))[0].smiles).toBe('C[C@H](N)C(=O)O');
  });
});

describe('a molfile pasted into a Smart Scheme species box', () => {
  /** A → box in a Smart Scheme, and the paste of main.ts into the box. */
  function box() {
    const { doc, ed } = editor();
    const m = plainMeasure(doc);
    Object.assign(ed, { measure: () => m, fullMeasure: () => m });
    let id = 0, holder = 0;
    doc.edit('make', () => {
      const c = ['A', 'B'].map((t, i) => doc.addCaption({ x: i * 120, y: 0, runs: [{ text: t }], justify: 'center' }).id);
      const r = doc.addArrow({ ...look, tail: { x: 30, y: 0 }, head: { x: 90, y: 0 }, step: { reactants: ['c' + c[0]], products: ['c' + c[1]], above: [], below: [], manual: true } }).id;
      id = makeSmart(doc, m, { ...none(), captions: new Set(c), arrows: new Set([r]) })!;
      holder = slotToHolder(doc, m, id, 1)!;
    });
    const said: string[] = [];
    const deps = { doc, Doc, addMolfile, editor: ed, chem, molfileOrSmiles, ownMolfile, is3D, flatten3D, flattenNote, sameDrawing: here, flash: (t: string) => said.push(t), drawnLeftOut, cxLeftOutNote: () => '',
      structureDoc, labelsAllowPaste: async () => true, askStereoGroups: async () => 'renumber', isEmpty: () => false };
    const run = (over: Record<string, unknown> = {}) => runnable<(h: number, got: unknown) => Promise<string>>(mainBody('function addNamed(') + mainBody('function molContents(') + mainBody('async function pasteIntoSpeciesBox('), 'pasteIntoSpeciesBox', { ...deps, ...over });
    return { doc, holder, said, run };
  }
  it('is laid out flat when it is 3-D, its stereocenter kept as a wedge (V02-24)', async () => {
    const { doc, holder, run } = box();
    expect(await run()(holder, { kind: 'text', text: ALANINE_3D })).toBe('filled');
    expect([...doc.bonds.values()].some((b) => b.display === 'wedge' || b.display === 'hash')).toBe(true);
    // (S)-alanine, C[C@H](N)C(=O)O (L-alanine, PubChem CID 5950)
    expect((await structures(doc))[0].smiles).toBe('C[C@H](N)C(=O)O');
  });
  it('says so when it could not be laid out flat', async () => {
    const { holder, said, run } = box();
    expect(await run({ chem: { ...chem, flatten3D: async () => null } })(holder, { kind: 'text', text: ALANINE_3D })).toBe('filled');
    expect(said.join(' ')).toContain(flattenNote(1));
  });
  it('keeps its repeat brackets round it when the scheme is laid out again', async () => {
    const { doc, holder, run } = box();
    expect(await run()(holder, { kind: 'text', text: hexaneMolfile() })).toBe('filled');
    expect(await read(doc)).toEqual([HEXANE]);
  });
});

const look = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
const none = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), shapes: new Set<number>(), arrows: new Set<number>() });

describe('a Smart Scheme species named in its step by a later atom (V02-08)', () => {
  /** Ethane → P → Q, the first step naming the ethane by its second atom. */
  function scheme() {
    const doc = new Doc(), m = plainMeasure(doc);
    let id = 0, old: number[] = [], fresh = 0;
    doc.edit('make', () => {
      old = [doc.addAtom(0, 0, 6).id, doc.addAtom(L, 0, 6).id];
      doc.addBond(old[0], old[1], 1);
      const c = ['P', 'Q'].map((t, i) => doc.addCaption({ x: 140 + i * 120, y: 0, runs: [{ text: t }], justify: 'center' }).id);
      const r = [
        doc.addArrow({ ...look, tail: { x: 40, y: 0 }, head: { x: 110, y: 0 }, step: { reactants: ['a' + old[1]], products: ['c' + c[0]], above: [], below: [], manual: true } }).id,
        doc.addArrow({ ...look, tail: { x: 170, y: 0 }, head: { x: 230, y: 0 }, step: { reactants: ['c' + c[0]], products: ['c' + c[1]], above: [], below: [], manual: true } }).id,
      ];
      id = makeSmart(doc, m, { ...none(), atoms: new Set(old), captions: new Set(c), arrows: new Set(r) })!;
      fresh = doc.addAtom(0, 400, 8).id;
    });
    return { doc, m, id, fresh, first: [...doc.arrows.keys()][0] };
  }
  it('keeps its place and the step\'s starting material when another structure takes its place', () => {
    const { doc, m, id, fresh, first } = scheme();
    doc.edit('replace', () => { expect(setSlotStructure(doc, m, id, 0, [fresh])).toBe(true); });
    expect(doc.arrows.get(first)!.step!.reactants).toEqual(['a' + fresh]);
    expect(readSmart(doc, m, id)!.slots.map((s) => s.items[0]?.atoms.includes(fresh) ?? false)).toEqual([true, false, false]);
  });
  it('keeps its place and the step\'s starting material when it is made text', () => {
    const { doc, m, id, first } = scheme();
    let cap = 0;
    doc.edit('text', () => { cap = holderToSlotText(doc, m, id, 0)!; });
    expect(doc.arrows.get(first)!.step!.reactants).toEqual(['c' + cap]);
    expect(readSmart(doc, m, id)!.slots.map((s) => slotName(doc, s)).slice(1)).toEqual(['P', 'Q']);
  });
});

describe('an energy diagram whose top structure was edited by hand (V02-12)', () => {
  /** A chain of eight standing upright, drawn for the transition state: pure geometry, any structure would do. */
  const drawn = (): Contents => {
    const d = new Doc();
    d.edit('b', () => {
      const a = Array.from({ length: 8 }, (_, i) => d.addAtom(i % 2 ? 7.2 : 0, i * 12.5, 6).id);
      for (let i = 0; i < 7; i++) d.addBond(a[i], a[i + 1], 1);
    });
    return d.contents();
  };
  const data = (): EnergyData => ({ ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 220, h: 150, paths: [{ name: 'A', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 12, drawn: drawn() }, { label: 'P', g: -5 }] }] });
  function made() {
    const doc = new Doc();
    doc.beforeCommit = (before) => refitFrames(doc, before, POINTS);
    doc.afterForget = (changed) => refitChangedFrames(doc, changed, POINTS);
    let id = 0;
    doc.edit('Energy', () => { id = putEnergy(doc, POINTS, data(), { x: 100, y: 100 }); });
    return { doc, id };
  }
  const plot = (doc: Doc, id: number) => { const s = doc.shapes.get(id)!; return plotFromBox(shapeBox(s), s.energy!, doc.style.bondLength); };
  it.each<[string, (doc: Doc, top: number) => void, number]>([
    ['deleting its top atom', (doc, top) => doc.removeAtom(top), 7],
    ['adding an atom above it', (doc, top) => { const t = doc.atoms.get(top)!; doc.addBond(top, doc.addAtom(t.x, t.y - 14.4, 6).id, 1); }, 9],
  ])('%s leaves the plot where it is, and one structure when an energy is changed', (_name, edit, left) => {
    const { doc, id } = made();
    expect(doc.atoms.size).toBe(8);
    const was = plot(doc, id);
    const top = [...doc.atoms.values()].sort((a, b) => a.y - b.y)[0].id;
    const boxWas = shapeBox(doc.shapes.get(id)!);
    doc.edit('Edit', () => edit(doc, top));
    // (the frame fits what is left, so its top edge moved)
    expect(Math.abs(shapeBox(doc.shapes.get(id)!).y1 - boxWas.y1)).toBeGreaterThan(5);
    const now = plot(doc, id);
    expect(now.at.x).toBeCloseTo(was.at.x, 1);
    expect(now.at.y).toBeCloseTo(was.at.y, 1);
    expect([now.w, now.h].map(Math.round)).toEqual([was.w, was.h].map(Math.round));
    doc.edit('Energy', () => {
      const e = structuredClone(doc.shapes.get(id)!.energy!);
      e.paths[0].points[2].g = -7;
      putEnergy(doc, POINTS, e, now.at, id);
    });
    expect(doc.atoms.size).toBe(left);
    expect(plot(doc, id).at.y).toBeCloseTo(was.at.y, 1);
  });
});

describe('a CO label on a metal in a ChemDraw file (V01-24)', () => {
  /** A metal with n CO labels round it. */
  const carbonyl = (z: number, n: number, label = 'CO') => {
    const doc = new Doc();
    doc.edit('b', () => {
      const m = doc.addAtom(0, 0, z).id;
      for (let i = 0; i < n; i++) { const t = (2 * Math.PI * i) / n; doc.addBond(m, doc.addAtom(L * Math.cos(t), L * Math.sin(t), 6, { label } as never).id, 1); }
    });
    return doc;
  };
  it('is written as carbon monoxide, C⁻≡O⁺ with no hydrogen on the carbon, giving its lone pair', () => {
    const x = new DOMParser().parseFromString(writeCdxml(carbonyl(26, 5)), 'text/xml');
    const inner = [...x.querySelectorAll('n[NodeType="Fragment"] > fragment')];
    expect(inner).toHaveLength(5);
    for (const f of inner) {
      const [c, o] = [...f.querySelectorAll('n:not([NodeType])')];
      // (carbon monoxide's Lewis structure, ⁻C≡O⁺: PubChem CID 281, SMILES [C-]#[O+])
      expect([c.getAttribute('Element'), c.getAttribute('Charge'), c.getAttribute('NumHydrogens')]).toEqual([null, '-1', '0']);
      expect([o.getAttribute('Element'), o.getAttribute('Charge')]).toEqual(['8', '1']);
      expect([...f.querySelectorAll('b')].map((b) => b.getAttribute('Order')).sort()).toEqual(['3', 'dative']);
    }
  });
  it.each<[string, number, number, string, string]>([
    // iron pentacarbonyl, C5FeO5 (PubChem CID 26040); nickel tetracarbonyl, C4NiO4 (PubChem CID 26039)
    ['Fe(CO)5', 26, 5, 'CO', 'C5FeO5'], ['Ni(CO)4 written OC', 28, 4, 'OC', 'C4NiO4'],
  ])('%s keeps its formula and labels through the file', async (_n, z, n, label, formula) => {
    const doc = carbonyl(z, n, label);
    const back = readCdxml(writeCdxml(doc)).doc;
    expect([...back.atoms.values()].filter((a) => a.label === label)).toHaveLength(n);
    expect((await structures(back)).map((s) => s.formula)).toEqual([formula]);
  });
  it('a CO that is not on a metal is still written as the group it is', () => {
    const doc = new Doc();
    doc.edit('b', () => { const c = doc.addAtom(0, 0, 6).id; doc.addBond(c, doc.addAtom(L, 0, 6, { label: 'CO' } as never).id, 1); });
    expect(writeCdxml(doc)).not.toMatch(/Order="3"/);
  });
});

describe('the command line\'s info on a Rac or Rel structure with a numbered repeat group (V01-21)', () => {
  /** 2-Hexanol, C6H14O (CCCCC(C)O, PubChem CID 12297), drawn CH3-[CH2]3-CH(OH)-CH3, its stereocenter wedged. */
  function hexanol(label = '3', flag?: 'Racemic' | 'Relative') {
    const doc = new Doc();
    doc.edit('b', () => {
      const a = [[0, 0], [12.5, 7.2], [25, 0], [37.5, 7.2], [25, -14.4]].map(([x, y], i) => doc.addAtom(x, y, i === 4 ? 8 : 6).id);
      doc.addBond(a[0], a[1], 1); doc.addBond(a[1], a[2], 1); doc.addBond(a[2], a[3], 1); doc.addBond(a[2], a[4], 1, 'wedge');
      const [l, r] = bracketsAround({ x1: 7.5, y1: 1, x2: 17.5, y2: 13 }, 'square');
      doc.addShape(l); doc.addShape({ ...r, repeat: label });
      if (flag) addChiralFlag(doc, a, flag);
    });
    return doc;
  }
  it('gives the racemate, as the same drawing without the bracket does, not one enantiomer', async () => {
    const [plain] = await structures(hexanol()), [rac] = await structures(hexanol('3', 'Racemic')), [rel] = await structures(hexanol('3', 'Relative'));
    // (2-hexanol: PubChem CID 12297)
    expect(plain.formula).toBe('C6H14O');
    expect(plain.smiles).not.toMatch(/&1|o1/);
    expect(rac.smiles).toMatch(/&1:/);
    expect(rel.smiles).toMatch(/o1:/);
    // (one repeat drawn, not three: the flag was kept already when nothing is drawn out)
    expect((await structures(hexanol('1', 'Racemic')))[0].smiles).toMatch(/&1:/);
  });
});

describe('Copy Reaction as RXN says what the file could not hold (V01-32)', () => {
  async function copy(doc: Doc, groups: number[][]) {
    const said: string[] = [], copied: string[] = [];
    const stepSpecies = runnable<unknown>(mainBody('async function stepSpecies('), 'stepSpecies', {
      doc, speciesMolfiles, toMolfile, savedMolfile, plainText, polymerForm, isPolymer: () => false, repeatGroups: () => [], hasWildcard: () => false,
      stepMembers: () => groups.map((atoms, i) => ({ role: ['Starting material', 'Product'][i], atoms, cap: null, species: undefined })),
      chem: { analyze: async (mols: unknown[]) => ({ results: mols.map(() => ({ formula: '', charge: 0, mw: 1, smiles: 'C' })) }) },
    });
    await runnable<(as: 'smiles' | 'rxn') => Promise<void>>(mainBody('async function copyReaction('), 'copyReaction', { stepArrowNotes: () => [], polymersInOneUnit,
      chem: { ready: true }, editor: { hasSelection: () => true }, WHY: {}, engineDownText: () => '', flash: (m: string) => said.push(m), pickedStep: () => ({ step: {}, items: [], m: {} }), stepSpecies, chemistryFrom: () => doc,
      reactionSmiles, rxnBlock, rxnBlockV3000, molNoteSentences, copyText: async (t: string, m: string) => { copied.push(t); said.push(m); },
    })('rxn');
    expect(copied).toHaveLength(1);
    return said.join(' ');
  }
  function drawing(display?: 'ionic', order = 1) {
    const doc = new Doc();
    const g = doc.edit('b', () => {
      const a = doc.addAtom(0, 0, 24).id, b = doc.addAtom(L, 0, 24).id, c = doc.addAtom(100, 0, 6).id, d = doc.addAtom(100 + L, 0, 6).id;
      doc.addBond(a, b, order, display); doc.addBond(c, d, 1);
      return [[a, b], [c, d]];
    });
    return copy(doc, g);
  }
  it('names ionic, partial and quadruple bonds, in the words of Copy as Molfile Text', async () => {
    expect(await drawing('ionic')).toMatch(/Copied the reaction as an RXN file\..*ionic/);
    expect(await drawing(undefined, 0.5)).toMatch(/Copied the reaction as an RXN file\..*partial/);
    expect(await drawing(undefined, 4)).toMatch(/Copied the reaction as an RXN file\..*[Qq]uadruple/);
    expect(await drawing()).toBe('Copied the reaction as an RXN file.');
  });
  it('and that a polymer is in it as one repeat unit', async () => {
    const doc = new Doc();
    const g = doc.edit('Draw', () => {
      const at = [0, 1, 2, 3].map((k) => doc.addAtom(k * 12.47, k % 2 ? -7.2 : 0, 6).id), other = [0, 1].map((k) => doc.addAtom(200 + k * L, 0, 6).id);
      for (let k = 1; k < 4; k++) doc.addBond(at[k - 1], at[k], 1);
      doc.addBond(other[0], other[1], 1);
      const [l, r] = bracketsAround({ x1: 6.3, y1: -16, x2: 31.1, y2: 8 }, 'square');
      doc.addShape(l); doc.addShape({ ...r, repeat: 'n' });
      return [other, at];
    });
    expect(await copy(doc, g)).toMatch(/Copied the reaction as an RXN file\. One species is a polymer, with each repeat unit written once\./);
  });
});
