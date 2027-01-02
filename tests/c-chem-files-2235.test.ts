// @vitest-environment jsdom
//
// Chemistry files and copied structures (coordinators #2235): dotted boxes and ovals, Copy as SMILES and
// Molfile with a bond left out of the selection, and the kept records of a deleted ChemDraw object.
//
// (Plumbing tests with invented drawings; the one structure is cyclohexane.)

import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { Editor, type Selection } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { StylePanel } from '../src/ui/style-panel';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { insertDrawing } from '../src/io/clipboard';
import { ACS_1996 } from '../src/style';
import { repeatGroups } from '../src/chem/polymer';
import * as extract from '../src/io/extract-drawing';
import { molfileToSave, readCmlFile, sceneToDoc } from '../src/io/chem-formats';
import { smilesMolfile } from '../src/chem/molfile';
import { addChiralFlag, stickFlag, structureFlag } from '../src/chem/chiral-flag';
import { loneStructure } from '../src/editor/lone-pick';
import { cellFavoriteLook, favoriteCellLook } from '../src/favorites';

const selection = (o: Partial<Record<keyof Selection, Iterable<number>>>): Selection => ({ atoms: new Set(o.atoms), bonds: new Set(o.bonds), captions: new Set(), arrows: new Set(), shapes: new Set(o.shapes) });
const shape = (kind: Shape['kind'], more: Partial<Shape> = {}) => {
  const doc = new Doc();
  const id = doc.edit('a', () => doc.addShape({ kind, x1: 10, y1: 10, x2: 60, y2: 40, ...more } as never).id);
  return { doc, id };
};
const reopened = (doc: Doc) => readCdxml(writeCdxml(doc, { name: 'a.cdxml' })).doc;

describe('Canvas: a dotted box or oval', () => {
  it('has Dotted beside Dashed in the Style panel', () => {
    for (const kind of ['rect', 'oval', 'line'] as const) {
      const { doc, id } = shape(kind);
      const section = document.createElement('section'), body = document.createElement('div');
      section.append(Object.assign(document.createElement('h2'), { textContent: 'Style' }));
      const p: StylePanel = new StylePanel(section, body, doc, () => selection({ shapes: [id] }), () => p.refresh());
      p.refresh(true);
      const dotted = [...body.querySelectorAll('label')].find((l) => l.textContent === 'Dotted')?.querySelector('input');
      expect(dotted, kind).toBeTruthy();
      dotted!.checked = true;
      dotted!.dispatchEvent(new Event('change', { bubbles: true }));
      expect(doc.shapes.get(id), kind).toMatchObject({ dotted: true, dashed: true });
      doc.undo();
      expect(doc.shapes.get(id)!.dotted, kind).toBeFalsy();
    }
  });
  it('stays dotted in a CDXML file, one from PowerPoint too, and is dashed for ChemDraw', () => {
    for (const kind of ['rect', 'oval'] as const) for (const look of [{ dotted: true, dashed: true }, { dotted: true }]) {
      const { doc } = shape(kind, look);
      expect(writeCdxml(doc, { name: 'a.cdxml' }), kind).toMatch(/(?:RectangleType|OvalType)="[^"]*Dashed/);
      const back = [...reopened(doc).shapes.values()];
      expect(back, kind).toHaveLength(1);
      expect(back[0], kind).toMatchObject({ kind, dotted: true, dashed: true });
      expect(back[0].hashSpacing, kind).toBeUndefined();
    }
  });
  it('is dashed or solid when another program made it so', () => {
    for (const kind of ['rect', 'oval'] as const) {
      expect([...reopened(shape(kind, { dashed: true }).doc).shapes.values()][0]).toMatchObject({ dashed: true });
      expect([...reopened(shape(kind, { dashed: true }).doc).shapes.values()][0].dotted).toBeFalsy();
      const solid = writeCdxml(shape(kind, { dotted: true, dashed: true }).doc, { name: 'a.cdxml' }).replace(/Dashed/g, '');
      const s = [...readCdxml(solid).doc.shapes.values()][0];
      expect([s.dashed, s.dotted ?? false]).toEqual([false, false]);
    }
  });
});

describe('Canvas: Copy as SMILES and Copy as Molfile Text with a bond Shift+clicked out of the selection', () => {
  const ring = () => {
    const doc = new Doc(), ids: number[] = [];
    doc.edit('ring', () => {
      for (let k = 0; k < 6; k++) ids.push(doc.addAtom(100 + 14.4 * Math.cos(k * Math.PI / 3), 100 + 14.4 * Math.sin(k * Math.PI / 3), 6).id);
      ids.forEach((id, k) => doc.addBond(id, ids[(k + 1) % 6], 1));
    });
    const host = document.createElement('div'), scene = document.createElement('canvas'), over = document.createElement('canvas');
    host.append(scene, over);
    const ed = new Editor(doc, new Renderer(scene, over), host);
    ed.paused = true;
    ed.sel = selection({ atoms: ids, bonds: doc.bonds.keys() });
    return { doc, ids, ed };
  };
  const mainSrc = readFileSync(`${process.cwd()}/src/main.ts`, 'utf8').replace(/\r\n/g, '\n');
  // (the command of main.ts made runnable with what it uses passed in, as tests/outside3-1254.test.ts does)
  const part = (start: string, end: string) => { const at = mainSrc.indexOf(start); return at < 0 ? '' : mainSrc.slice(at, mainSrc.indexOf(end, at) + end.length); };
  const run = async (name: 'copyMolfile' | 'copySmiles' | 'exportMolfile', doc: Doc, ed: Editor): Promise<string> => {
    const head = { copyMolfile: 'function copyMolfile(', copySmiles: 'async function copySmiles(', exportMolfile: 'async function exportMolfile(' }[name];
    const code = [part('const pickedWithFrames = ', ';\n'), part('const loneAtomStructure = ', ';\n'), part('function chemistryInSelection(', '\n}\n'), part('const chemistryFrom = ', ';\n'), part(head, '\n}\n')].join('\n');
    const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    let text = '';
    const deps = {
      doc, editor: ed, molfileToSave, smilesMolfile, loneStructure, withoutLeftOut: extract.withoutLeftOut, withFrameMembers: extract.withFrameMembers, framePicked: extract.framePicked, structuresLeft: extract.structuresLeft, withDrawnOut: extract.withDrawnOut, selectionHoldsStructure: () => true, selectedSpecies: () => [], groupedIons: () => [], placeSpecies: () => [], drawingSpecies: () => [],
      drawnAtomIds: () => doc.atoms.keys(), chem: { ready: true }, sameDrawing: () => ({ left: () => false }), polymerForm: () => null, isPolymer: () => false, repeatGroups: () => [], smilesForCopy: async (molblock: string) => { text = molblock; return null; },
      flash: () => undefined, WHY: {}, NOTHING_TO_COPY: '', SELECT_STRUCTURE_TO_COPY: '', NO_STRUCTURE_TO_COPY: '', REPEAT_LEFT_SMILES: '', molfileNote: () => '', copyText: async (t: string) => { text = t; },
      withExtension: (n: string) => n, focusTab: () => ({ name: 'a' }), MOL: { extension: 'mol' }, saveCopy: async (_n: string, _t: unknown, write: (t: object) => Promise<void>) => write({}), writeFile: async (_r: unknown, _n: unknown, t: string) => { text = t; },
    };
    await (new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as () => Promise<void>)();
    return text;
  };
  const COMMANDS = ['copyMolfile', 'copySmiles', 'exportMolfile'] as const;
  const toggle = (ed: Editor, id: number) => (ed as unknown as { toggleSel(h: { kind: 'bond'; id: number }): void }).toggleSel({ kind: 'bond', id });
  const atoms = (molblock: string) => Number(molblock.split('\n')[3].slice(0, 3));
  const bonds = (molblock: string) => Number(molblock.split('\n')[3].slice(3, 6));

  it('writes the structure without that bond, in each command', async () => {
    for (const name of COMMANDS) {
      const { doc, ids, ed } = ring(), out = doc.bondBetween(ids[0], ids[1])!.id;
      expect(bonds(await run(name, doc, ed)), name).toBe(6);
      toggle(ed, out);
      const mol = await run(name, doc, ed);
      expect([name, atoms(mol), bonds(mol)]).toEqual([name, 6, 5]);
      // (the drawing keeps it)
      expect(doc.bonds.has(out)).toBe(true);
    }
  });
  it('and the Assistant and Copy Reaction are given the structure without it too', async () => {
    const { doc, ids, ed } = ring(), out = doc.bondBetween(ids[0], ids[1])!.id, head = [part('const pickedWithFrames = ', ';\n'), part('const loneAtomStructure = ', ';\n'), part('const chemistryFrom = ', ';\n'), part('const chemistryLeft = ', ';\n')].join('\n');
    /** What a function of main.ts gives the writers. */
    const given = async (code: string, call: string): Promise<Doc[]> => {
      const got: Doc[] = [], js = ts.transpileModule(`${head}\n${code}`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
      const deps = {
        doc, editor: ed, loneStructure, withoutLeftOut: extract.withoutLeftOut, withFrameMembers: extract.withFrameMembers, structuresLeft: extract.structuresLeft, WHY: {}, chem: { ready: true, molToSmiles: async () => null }, flash: () => undefined, pickedStep: () => ({}),
        stepSpecies: async (...a: unknown[]) => { got.push((a[5] ?? doc) as Doc); return [{ role: 'Conditions', repeatLeft: true }]; }, REPEAT_LEFT_SMILES: '',
        structuresSmiles: async (from: Doc) => { got.push(from); return { count: 0 }; }, picked: [new Set(ids)], items: [], gone: () => false,
      };
      await (new Function(...Object.keys(deps), `${js}; return ${call};`)(...Object.values(deps)) as () => Promise<unknown>)();
      return got;
    };
    const copyReaction = part('async function copyReaction(', '\n}\n'), assistant = `async function ask() { ${part('const smilesOf = ', ';\n')} ${part('const from = chemistryFrom(), got = await', ';\n')} }`;
    for (const [code, call] of [[copyReaction, '() => copyReaction("smiles")'], [assistant, 'ask']] as const) {
      expect((await given(code, call)).map((d) => d.bonds.size)).toEqual([6]);
      toggle(ed, out);
      expect((await given(code, call)).map((d) => d.bonds.size)).toEqual([5]);
      toggle(ed, out);
    }
  });
  it('and so are the library, the Draw window and a linked AI app', async () => {
    const { doc, ids, ed } = ring(), out = doc.bondBetween(ids[0], ids[1])!.id;
    const head = [part('const pickedWithFrames = ', ';\n'), part('const loneAtomStructure = ', ';\n'), part('const chemistryFrom = ', ';\n'), part('const chemistryLeft = ', ';\n')].join('\n');
    const library = part('async function selectedForLibrary(', '\n}\n'), draw = part('function selectionContents(', '\n}\n');
    const linked = `function link(d, t) { ${part('const from = chem.ready && d === doc', ';\n')} return shown; }`;
    const js = ts.transpileModule([head, library, draw, linked].join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const deps = {
      doc, editor: ed, loneStructure, withoutLeftOut: extract.withoutLeftOut, withFrameMembers: extract.withFrameMembers, structuresLeft: extract.structuresLeft, WHY: {}, chem: { ready: true }, docActive: () => false, sheetActive: () => false, chosenStructures: () => [new Set(ids)],
      partsOf: () => [], structuresFor: async (from: Doc) => from.bonds.size, withSmiles: (n: number) => n, focusTab: () => 1, withoutHidden: (d: Doc) => d,
      copiedDrawing: (from: Doc, sel: { bonds: Set<number> }) => ({ contents: () => [from.bonds.size, sel.bonds.size] }),
      // (the counterions grouped with a charged structure go with it: this one is uncharged, #2590)
      chargedWithRepeats: () => false, groupedIonFragments: () => [], repeatGroups: () => [], groupedIons: () => [],
    };
    const run = new Function(...Object.keys(deps), `${js}; return async () => [await selectedForLibrary(), ...selectionContents(), link(doc, 1).bonds.size];`)(...Object.values(deps)) as () => Promise<number[]>;
    expect(await run()).toEqual([6, 6, 6, 6]);
    toggle(ed, out);
    expect(await run()).toEqual([5, 5, 5, 5]);
  });
  /** CH3–CH2–Cl selected whole, and ethane beside it; with the bonds between the atoms, in order. */
  const chloride = () => {
    const doc = new Doc(), ids: number[] = [];
    doc.edit('new', () => {
      ([[0, 0, 6], [12, 7, 6], [24, 0, 17], [80, 0, 6], [92, 7, 6]] as const).forEach(([x, y, z]) => ids.push(doc.addAtom(x, y, z).id));
      for (const [i, j] of [[0, 1], [1, 2], [3, 4]]) doc.addBond(ids[i], ids[j], 1);
    });
    const host = document.createElement('div'), scene = document.createElement('canvas'), over = document.createElement('canvas');
    host.append(scene, over);
    const ed = new Editor(doc, new Renderer(scene, over), host);
    ed.paused = true;
    // (picked by its bonds, as a click on each picks them)
    ed.sel = selection({});
    const click = (i: number, j: number) => toggle(ed, doc.bondBetween(ids[i], ids[j])!.id);
    return { doc, ids, ed, click };
  };
  it('and an end atom whose bond is clicked out goes with it, whole structures asked for or not', () => {
    const { doc, ids, ed, click } = chloride();
    click(0, 1); click(1, 2); click(1, 2);
    expect([...ed.sel.atoms].sort()).toEqual([ids[0], ids[1]].sort());
    const from = extract.withoutLeftOut(doc, ed.copySelection()), whole = new Set(ids.slice(0, 3));
    expect(from.bondBetween(ids[1], ids[2])).toBeUndefined();
    expect(extract.structuresLeft(doc, from, [whole, new Set(ids.slice(3))], ed.sel.atoms).map((x) => [...x])).toEqual([ids.slice(0, 2), ids.slice(3)]);
    // (a bond in the middle: a part on each side with something selected of it)
    expect(extract.structuresLeft(doc, from, [whole], new Set(ids)).map((x) => [...x])).toEqual([ids.slice(0, 2), [ids[2]]]);
  });
  it('and a part keeps its structure’s chiral flag, wherever the flag was stuck', async () => {
    const { doc, ids, ed, click } = chloride();
    // (whatever C2, the stereocenter, is drawn with; the Rac flag stuck to the chlorine)
    doc.edit('Flag', () => { stickFlag(doc, doc.shapes.get(addChiralFlag(doc, ids.slice(0, 3), 'Racemic')!)!, [ids[2]]); });
    expect(structureFlag(doc, ids.slice(0, 1))!.pin!.ref).toEqual([ids[2]]);
    click(0, 1); click(1, 2); click(1, 2);
    const from = extract.withoutLeftOut(doc, ed.copySelection());
    expect([structureFlag(from, [ids[0]])?.symbol, structureFlag(from, [ids[2]])]).toEqual(['Racemic', undefined]);
    // (what the drawing itself has stays)
    expect([doc.shapes.size, structureFlag(doc, [ids[0]])!.pin!.ref]).toEqual([1, [ids[2]]]);
  });
  it('and what is put in its place by the Assistant or a linked AI app takes only what was sent', () => {
    const { doc, ids, ed, click } = chloride();
    click(0, 1); click(1, 2); click(1, 2);
    const js = ts.transpileModule(['const pickedWithFrames = ', 'const loneAtomStructure = ', 'const chemistryFrom = ', 'const chemistryLeft = ', 'const chosenLeft = '].map((x) => part(x, ';\n')).join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const deps = { doc, editor: ed, loneStructure, withoutLeftOut: extract.withoutLeftOut, withFrameMembers: extract.withFrameMembers, structuresLeft: extract.structuresLeft, chosenStructures: () => [new Set(ids.slice(0, 3))] };
    // (one bond of another molecule clicked out: a lone bond still stands for its structure)
    const other = doc.bondBetween(ids[3], ids[4])!.id, sel = { ...selection({ atoms: ids.slice(0, 2), bonds: [doc.bondBetween(ids[0], ids[1])!.id] }), leftOut: new Set([other]) };
    expect(loneStructure(doc, sel)?.size).toBe(3);
    // (one bond is left selected: it no longer stands for the whole structure)
    expect((new Function(...Object.keys(deps), `${js}; return chosenLeft();`)(...Object.values(deps)) as Set<number>[]).map((x) => [...x])).toEqual([ids.slice(0, 2)]);
    // (the two guard calls are one replaceTargetNow now, which applyAssistantAction asks before and after the wait: #2590)
    const assistant = part('function replaceTargetNow(', '\n}\n') + part('async function applyAssistantAction(', '\n}\n');
    expect([assistant.match(/chosenLeft\(\)/g)?.length, part('  insert: async (cdxml', '\n  },').includes('chosenLeft()')]).toEqual([2, true]);
  });
  it('and a molecule nothing is selected of any more is whole', () => {
    const { doc, ids, ed, click } = chloride();
    click(0, 1); click(3, 4); click(3, 4);
    expect(ed.sel.atoms.has(ids[3])).toBe(false);
    expect(extract.withoutLeftOut(doc, ed.copySelection()).bonds.size).toBe(3);
  });
  it('and a frame round the structure does not bring the bond back', () => {
    const { doc, ids, ed, click } = chloride();
    doc.edit('Frame', () => { doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 34, y2: 17, frame: { atoms: [ids[0]], captions: [], arrows: [], shapes: [], padX: 7, padY: 7 } } as never); });
    click(0, 1); click(1, 2); click(1, 2);
    expect(extract.withoutLeftOut(doc, ed.copySelection()).bondBetween(ids[1], ids[2])).toBeUndefined();
  });
  it('writes the whole structure when nothing, or only one atom, is left selected', async () => {
    const { doc, ids, ed } = ring(), out = doc.bondBetween(ids[2], ids[3])!.id;
    ed.sel = selection({});
    toggle(ed, out);
    toggle(ed, out);
    expect(ed.sel.atoms.size).toBe(0);
    expect(bonds(await run('exportMolfile', doc, ed))).toBe(6);
    ed.sel = selection({ atoms: [ids[0]] });
    toggle(ed, out);
    toggle(ed, out);
    expect([...ed.sel.atoms]).toEqual([ids[0]]);
    for (const name of COMMANDS) expect(bonds(await run(name, doc, ed)), name).toBe(6);
  });
  it('keeps the hydrogen a stereocenter is read by, as Copy does', async () => {
    for (const name of COMMANDS) {
      const { doc, ed } = ring();
      let h = 0;
      doc.edit('new', () => {
        for (const id of [...doc.atoms.keys()]) doc.removeAtom(id);
        const c = doc.addAtom(200, 200, 6).id;
        ([[9, 0], [17, 1], [35, 2]] as const).forEach(([z, k]) => doc.addBond(c, doc.addAtom(200 + 14 * Math.cos(k * 1.5), 200 + 14 * Math.sin(k * 1.5), z).id, 1));
        h = doc.addBond(c, doc.addAtom(195, 186, 1).id, 1, 'wedge').id;
      });
      ed.sel = selection({ atoms: doc.atoms.keys(), bonds: doc.bonds.keys() });
      toggle(ed, h);
      const mol = await run(name, doc, ed);
      expect([name, atoms(mol), bonds(mol)]).toEqual([name, 5, 4]);
      expect(mol).toMatch(/^ {2}\d {2}\d {2}1 {2}1/m);
    }
  });
});

describe('Canvas: a ChemDraw object pasted after another with its number was deleted', () => {
  const object = (record: string) => {
    const doc = new Doc();
    doc.edit('a', () => {
      const a = doc.addAtom(100, 100, 6, { ole: { id: 1, prog: 'ChemDraw.Document.6.0' } }).id, b = doc.addAtom(114, 100, 8, { ole: { id: 1, prog: 'ChemDraw.Document.6.0' } }).id;
      doc.addBond(a, b, 1);
      if (record) doc.addKept([{ xml: record, refs: {}, ole: 1 } as never]);
    });
    return doc;
  };
  const records = (doc: Doc) => extract.extractDrawing(doc, selection({ atoms: doc.atoms.keys() })).kept.map((k) => k.xml);

  it('does not take on the deleted object\'s records', () => {
    for (const mine of ['', '<bracketedgroup BracketUsage="Mer"/>']) {
      const doc = object('<bracketedgroup BracketUsage="SRU"/>');
      doc.edit('Delete', () => { for (const id of [...doc.atoms.keys()]) doc.removeAtom(id); });
      insertDrawing(doc, object(mine), { x: 200, y: 200 });
      expect(doc.atoms.size).toBe(2);
      expect(records(doc)).toEqual(mine ? [mine] : []);
    }
  });
  it('keeps its own when it is cut and pasted back', () => {
    const doc = object('<bracketedgroup BracketUsage="SRU"/>'), copy = extract.extractDrawing(doc, null);
    doc.edit('Cut', () => { for (const id of [...doc.atoms.keys()]) doc.removeAtom(id); });
    insertDrawing(doc, copy, { x: 200, y: 200 });
    expect(records(doc)).toEqual(['<bracketedgroup BracketUsage="SRU"/>']);
  });
});

describe('Spreadsheet: a dotted outline in a format favorite', () => {
  it('goes from a shape to cells and from cells to a shape', () => {
    for (const shape of [{ dotted: true, dashed: true }, { dotted: true }]) expect(favoriteCellLook({ shape: { ...shape, color: '#c00000', lineWidth: 1 } })!.borders!.top).toEqual({ style: 'dotted', color: '#c00000' });
    expect(favoriteCellLook({ shape: { dashed: true, color: '#c00000', lineWidth: 1 } })!.borders!.top!.style).toBe('dashed');
    expect(cellFavoriteLook({ borders: { top: { style: 'dotted', color: '#c00000' } } }).shape).toMatchObject({ dotted: true, dashed: true });
    expect(cellFavoriteLook({ borders: { top: { style: 'dashed' } } }).shape!.dotted).toBeUndefined();
  });
});

describe('CML: repeat units written as Marvin writes them', () => {
  it('are read with their count or letter', () => {
    // (hexane with its four CH2 as one bracketed group: ChemAxon, Marvin Documents format, MultipleSgroup and SruSgroup)
    const cml = (role: string, title: string): string => `<cml><molecule id="m1"><atomArray>${[1, 2, 3].map((k) => `<atom id="a${k}" elementType="C" x2="${k * 1.3}" y2="${(k % 2) * 0.7}"/>`).join('')}</atomArray><bondArray><bond atomRefs2="a1 a2" order="1"/><bond atomRefs2="a2 a3" order="1"/></bondArray><molecule id="sg1" role="${role}" title="${title}" atomRefs="a2"/></molecule></cml>`;
    for (const [role, title] of [['MultipleSgroup', '4'], ['SruSgroup', 'n']]) {
      const { doc } = sceneToDoc(readCmlFile(cml(role, title))!, ACS_1996);
      expect([doc.atoms.size, repeatGroups(doc).map((g) => [g.text, g.inner.length])]).toEqual([3, [[title, 1]]]);
    }
  });
  /** Three carbons in a zigzag named a1 to a3, the middle one in brackets with `title`, `x` further right. */
  const unit = (title: string, x = 0, extra = ''): string => `<molecule id="m${x}"${extra}><atomArray>${[1, 2, 3].map((k) => `<atom id="a${k}" elementType="C" x2="${x + k * 1.3}" y2="${(k % 2) * 0.7}"/>`).join('')}</atomArray><bondArray><bond atomRefs2="a1 a2" order="1"/><bond atomRefs2="a2 a3" order="1"/></bondArray><molecule id="sg${x}" role="MultipleSgroup" atomRefs="a2" title="${title}"/></molecule>`;
  const groupsOf = (cml: string) => { const { doc } = sceneToDoc(readCmlFile(cml)!, ACS_1996); return { doc, groups: repeatGroups(doc) }; };
  it('and with their brackets facing in where the file counts y downwards, as Chem4Word does', () => {
    // (Chem4Word's namespace, from its source: github.com/Chem4Word/Version3)
    for (const ns of ['', ' xmlns:c4w="http://www.chem4word.com/cml"']) {
      const { doc, groups } = groupsOf(`<cml${ns}>${unit('4')}</cml>`);
      expect(groups.map((g) => [g.text, g.inner.length]), ns).toEqual([['4', 1]]);
      // (the left bracket is drawn from top to bottom one way, the right one the other)
      const [l, r] = [...doc.shapes.values()].filter((x) => x.kind === 'bracket').sort((p, q) => p.x1 - q.x1);
      expect(Math.sign(l.y2 - l.y1), ns).toBe(-Math.sign(r.y2 - r.y1));
    }
  });
  it('and on the molecule that holds them, where another in the same one uses the same atom ids', () => {
    const { doc, groups } = groupsOf(`<cml><molecule id="w">${unit('4')}${unit('3', 20)}</molecule></cml>`);
    const at = (n: string) => groups.find((g) => g.text === n)!.inner.map((id) => doc.atoms.get(id)!.x);
    expect(groups.map((g) => g.text).sort()).toEqual(['3', '4']);
    expect(at('4')[0]).toBeLessThan(at('3')[0]);
    // (a group that is round neither of the two is none's)
    expect(groupsOf(`<cml><molecule id="w">${unit('4')}${unit('3', 20)}<molecule id="sg" role="MultipleSgroup" atomRefs="a2" title="5"/></molecule></cml>`).groups.map((g) => g.text).sort()).toEqual(['3', '4']);
  });
  it('and up to the same number in a reaction without an arrow as in any other file', () => {
    const many = Array.from({ length: 210 }, (_, k) => `<reactant>${unit('4', 10 * k)}</reactant>`).join('');
    const scene = readCmlFile(`<cml><reaction><reactantList>${many}</reactantList></reaction></cml>`)!;
    expect(scene.mols.reduce((t, m) => t + (m.repeats?.length ?? 0), 0)).toBe(200);
    expect(scene.mols.reduce((t, m) => t + (m.unitsLeft ?? 0), 0)).toBe(10);
  });
  it('and molecules one inside another, as deep as a file may have them, are not read by a call for each', { timeout: 30_000 }, () => {
    // (jsdom's parser takes most of the time this needs)
    const deep = 4900;
    expect(readCmlFile(`<cml><molecule id="m"><atomArray><atom id="a1" elementType="C" x2="0" y2="0"/></atomArray>${'<molecule>'.repeat(deep)}${'</molecule>'.repeat(deep)}</molecule></cml>`)!.mols[0].atoms.length).toBe(1);
  });
});
