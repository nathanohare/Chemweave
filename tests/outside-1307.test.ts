// @vitest-environment jsdom
//
// Outside review of the maintainer's picks (flip of a Haworth ring or a meso structure, one rule for
// the typed species a whole drawing counts). Every drawing is built here.
//
// Sources of the molecules (isomeric SMILES as PubChem lists them):
// - magnesium chloride: PubChem CID 5360315, [Mg+2].[Cl-].[Cl-]; pyridinium: PubChem CID 4282
//   (pyridinium chloride), c1cc[nH+]cc1; ethanol: PubChem CID 702, CCO.
// - meso-tartaric acid: PubChem CID 447315; meso-2,3-butanediol, (2R,3S)-butane-2,3-diol: PubChem
//   CID 220010, C[C@H]([C@H](C)O)O; (E)-but-2-ene: PubChem CID 62695, C/C=C/C; penta-2,3-diene:
//   PubChem CID 136378, an allene chiral about its C=C=C axis.
// - A salt is neutral: its ions' charges add up to zero (IUPAC Gold Book, "salt").
// - Haworth projections: IUPAC Nomenclature of Carbohydrates, 2-Carb-7.2 (Pure Appl. Chem. 1996,
//   68, 1919).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { Doc, type Caption } from '../src/model';
import { ACS_1996 } from '../src/style';
import { bracketsAround } from '../src/objects';
import { addMolfile, drawingSpecies, writeMolFile } from '../src/io/chem-formats';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';
import { withFrameContents } from '../src/editor/arrange';
import { flipChangedMolecule, flipMadeOtherMolecule, flipMolfile, flipStructureAtoms } from '../src/chem/flip-mirror';
import { groupedIons, placeSpecies } from '../src/chem/species';
import { mdlctOf } from '../src/io/clipboard';

window.requestAnimationFrame = () => 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const molSmiles = async (mb: string): Promise<string | null> => { const m = RDKit.get_mol(mb); if (!m) return null; try { return m.get_smiles() as string; } finally { m.delete(); } };
const netCharge = (mb: string) => { const m = RDKit.get_mol(mb); try { return (JSON.parse(m.get_json()).molecules[0].atoms as { chg?: number }[]).reduce((q, a) => q + (a.chg ?? 0), 0); } finally { m.delete(); } };

function drawn(smi: string, x = 200, y = 200, doc = new Doc()): Doc {
  const m = RDKit.get_mol(smi);
  m.set_new_coords(true);
  doc.bulk(() => addMolfile(doc, m.get_molblock(), x, y));
  m.delete();
  return doc;
}
function template(id: string): Doc {
  const doc = new Doc();
  doc.bulk(() => placeTemplate(doc, templateById(id)!, { ...freePlacement({ x: 200, y: 200 }, doc.style.bondLength), mirror: false }));
  return doc;
}
function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  const pm = plainMeasure(doc);
  Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
  ed.setTool('select');
  return ed;
}
const cap = (doc: Doc, text: string, x: number, y: number, more: Partial<Caption> = {}) => {
  let c!: Caption;
  doc.bulk(() => { c = doc.addCaption({ x, y, runs: [{ text }], justify: 'left', ...more }); });
  return c;
};
const center = (doc: Doc, ids = [...doc.atoms.keys()]) => {
  const as = ids.map((id) => doc.atoms.get(id)!);
  return { x: as.reduce((s, a) => s + a.x, 0) / as.length, y: as.reduce((s, a) => s + a.y, 0) / as.length };
};
/** A selection of the frame shape alone, as a click on an auto-fit frame picks it. */
const frameOnly = (doc: Doc) => {
  let id = 0;
  doc.bulk(() => {
    const frame = { atoms: [[...doc.atoms.keys()][0]], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: true };
    id = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 400, y2: 400, frame } as never).id;
  });
  return { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set([id]) };
};

describe('typed ions counted with a whole drawing', () => {
  it('a structure with an implausibly large charge does not have its typed ion written hundreds of times', () => {
    // (a damaged file can give an atom any charge; the typed Cl⁻ beside it is not written once for each)
    const doc = new Doc();
    doc.bulk(() => { const a = doc.addAtom(200, 200, 12); doc.updateAtom(a.id, { charge: 500 }); });
    cap(doc, 'Cl-', 230, 200);
    expect(() => drawingSpecies(doc)).not.toThrow();
    expect(drawingSpecies(doc).length).toBeLessThanOrEqual(24);
    // (Mg²⁺ with one Cl⁻ typed is still MgCl₂)
    const mg = drawn('[Mg+2]');
    const c = center(mg);
    cap(mg, 'Cl-', c.x + 60, c.y);
    expect(drawingSpecies(mg).map((s) => s.text)).toEqual(['Cl', 'Cl']);
  });

  it('a charged unit in a numbered repeat group is balanced as written out: CH3–[NH2⁺–CH2]3–CH3 with Cl⁻ typed once is written with three Cl⁻', async () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    doc.edit('d', () => {
      const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100, i === 1 ? 7 : 6));
      doc.updateAtom(a[1].id, { charge: 1 });
      for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: '3' });
    });
    cap(doc, 'Cl-', 380, 96);
    const text = writeMolFile(doc).text;
    // (the file holds the three ammonium units and three chlorides: a neutral salt)
    expect(netCharge(text)).toBe(0);
    expect((await molSmiles(text))!.split('.').filter((p) => p === '[Cl-]')).toHaveLength(3);
  });

  it('Export Molfile with nothing selected balances only the structures drawn, not a hidden one', () => {
    // ethanol drawn, a pyridinium in a hidden figure, and Cl⁻ typed: the file is ethanol alone
    const doc = drawn('CCO');
    const ethanol = [...doc.atoms.keys()];
    drawn('c1cc[nH+]cc1', 400, 200, doc);
    const c = center(doc, ethanol);
    cap(doc, 'Cl-', c.x + 60, c.y);
    const mainSrc = readFileSync(`${process.cwd()}/src/main.ts`, 'utf8').replace(/\r\n/g, '\n');
    const start = 'function chemistryInSelection(): { atoms: number[]; species: PlacedSpecies[] } {';
    const at = mainSrc.indexOf(start);
    expect(at).toBeGreaterThan(-1);
    const js = ts.transpileModule(mainSrc.slice(at, mainSrc.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const m = plainMeasure(doc);
    const deps = {
      doc, editor: { sel: { atoms: new Set<number>() }, measure: () => m },
      selectedSpecies: () => [], loneAtomStructure: () => null, drawnAtomIds: () => ethanol,
      groupedIons, placeSpecies, drawingSpecies,
    };
    const run = new Function(...Object.keys(deps), `${js}; return chemistryInSelection;`)(...Object.values(deps)) as () => { atoms: number[]; species: { text?: string }[] };
    const got = run();
    expect(got.atoms).toEqual(ethanol);
    expect(got.species).toEqual([]);
  });

  it('Copy puts a selected typed reagent in the MDLCT molfile, as a selection counts what was selected', () => {
    // (the copied part is the selection: ethanol and a neutral reagent typed beside it, both picked)
    const doc = drawn('CCO');
    const c = center(doc);
    cap(doc, 'CH2Cl2', c.x + 80, c.y);
    const bytes = mdlctOf(doc, true)!;
    const lines: string[] = [];
    for (let i = 0; i < bytes.length; i += 1 + bytes[i]) lines.push(String.fromCharCode(...bytes.subarray(i + 1, i + 1 + bytes[i])));
    // ethanol's C, C, O and dichloromethane's C, Cl, Cl
    const counts = lines[3].trim().split(/\s+/);
    expect(Number(counts[0])).toBe(6);
  });
});

describe('a plain Flip and the note that it made the enantiomer', () => {
  const flipSays = async (doc: Doc) => {
    const ed = editorOf(doc);
    ed.sel.atoms = new Set(doc.atoms.keys()); ed.sel.bonds = new Set(doc.bonds.keys());
    const ids = flipStructureAtoms(doc, ed.sel.atoms, ed.sel.bonds);
    const before = flipMolfile(doc, ids);
    ed.flip('h');
    return flipMadeOtherMolecule(before, flipMolfile(doc, ids), molSmiles);
  };
  it('kept for an allene drawn with a wedge beside a readable E double bond', async () => {
    const doc = drawn('CC=C=CC.C/C=C/C');
    // (the wedge from an end of the C=C=C, its narrow end there)
    const doubles = (id: number) => doc.adj.get(id)!.map((x) => doc.bonds.get(x)!).filter((b) => b.order === 2);
    const mid = [...doc.atoms.keys()].find((id) => doubles(id).length === 2)!;
    const ends = new Set(doubles(mid).map((b) => (b.a1 === mid ? b.a2 : b.a1)));
    const allene = [...doc.bonds.values()].find((b) => b.order === 1 && ends.has(b.a1))!;
    doc.bulk(() => doc.updateBond(allene.id, { display: 'wedge' }));
    expect(await flipSays(doc)).toBe('axis');
    // (E-but-2-ene alone is its own mirror image: nothing to say)
    expect(await flipSays(drawn('C/C=C/C'))).toBe(false);
  });
  it('kept for R1–CH(OH)–CH(OH)–R2, which is chiral though R1 = R2 would be meso', async () => {
    const meso = 'C[C@H]([C@H](C)O)O';
    expect(await flipSays(drawn(meso))).toBe(false);
    const doc = drawn(meso);
    const methyls = [...doc.atoms.values()].filter((a) => a.z === 6 && doc.adj.get(a.id)!.length === 1);
    expect(methyls).toHaveLength(2);
    doc.bulk(() => { doc.updateAtom(methyls[0].id, { label: 'R1' }); doc.updateAtom(methyls[1].id, { label: 'R2' }); });
    expect(await flipSays(doc)).toBe(true);
  });
});

describe('flipSelection in main.ts', () => {
  const mainSrc = readFileSync(`${process.cwd()}/src/main.ts`, 'utf8').replace(/\r\n/g, '\n');
  const flipSelectionOf = (deps: Record<string, unknown>) => {
    const at = mainSrc.indexOf('function flipSelection(');
    expect(at).toBeGreaterThan(-1);
    const js = ts.transpileModule(mainSrc.slice(at, mainSrc.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    return new Function(...Object.keys(deps), `${js}; return flipSelection;`)(...Object.values(deps)) as (axis: 'h' | 'v', keep: boolean) => void;
  };
  const setup = (doc: Doc, over: Record<string, unknown> = {}) => {
    const ed = editorOf(doc);
    const told: { r?: unknown; other?: Promise<boolean> } = {};
    const notes: string[] = [];
    let flips = 0;
    const real = ed.flip.bind(ed);
    ed.flip = ((...a: Parameters<Editor['flip']>) => { flips++; return real(...a); }) as Editor['flip'];
    const deps = {
      chem: { ready: true, molToSmiles: molSmiles }, doc, editor: ed,
      flipStructureAtoms, flipMolfile, flipMadeOtherMolecule, flipChangedMolecule, withFrameContents,
      deckNow: () => null, undo: () => { doc.undo(); }, flash: (s: string) => { notes.push(s); },
      flipped: (r: unknown, other?: Promise<boolean>) => { told.r = r; told.other = other; },
      siActive: () => false, sheetActive: () => false, docActive: () => false, settlePendingEdits: () => {},
      ...over,
    };
    return { ed, told, notes, flips: () => flips, run: flipSelectionOf(deps) };
  };
  it('a meso structure in a selected auto-fit frame is read before and after the flip', async () => {
    const doc = drawn('[C@@H]([C@@H](C(=O)O)O)(C(=O)O)O');
    const s = setup(doc);
    s.ed.sel = frameOnly(doc);
    s.run('h', false);
    expect(s.told.r).toBe('stereo');
    expect(s.told.other).toBeDefined();
    expect(await s.told.other).toBe(false);
  });
  it('a Haworth ring in a selected auto-fit frame gets the engine\'s check after Flip, Preserve Stereochemistry', async () => {
    const doc = template('b-glc');
    let asked = '';
    const s = setup(doc, { flipChangedMolecule: async (before: string) => { asked = before; return false; } });
    s.ed.sel = frameOnly(doc);
    s.run('h', true);
    await Promise.resolve();
    expect(asked).toContain('M  END');
  });
  const changedAnyway = async () => true;
  it('the fallback flips again only when the Undo took the flip back', async () => {
    const doc = template('b-glc');
    // (Undo refused, as during a drag: no second flip)
    const s = setup(doc, { flipChangedMolecule: changedAnyway, undo: () => {} });
    s.ed.sel.atoms = new Set(doc.atoms.keys()); s.ed.sel.bonds = new Set(doc.bonds.keys());
    s.run('h', true);
    await new Promise((r) => setTimeout(r, 0));
    expect(s.flips()).toBe(1);
    // (Undo taken back: flipped again as an ordinary ring)
    const doc2 = template('b-glc');
    const t = setup(doc2, { flipChangedMolecule: changedAnyway });
    t.ed.sel.atoms = new Set(doc2.atoms.keys()); t.ed.sel.bonds = new Set(doc2.bonds.keys());
    t.run('h', true);
    await new Promise((r) => setTimeout(r, 0));
    expect(t.flips()).toBe(2);
  });
  it('the fallback does nothing when a spreadsheet, a document or an SI project is in front', async () => {
    for (const front of ['sheetActive', 'docActive', 'siActive']) {
      const doc = template('b-glc');
      let undone = 0;
      const s = setup(doc, { flipChangedMolecule: changedAnyway, undo: () => { undone++; }, [front]: () => true });
      s.ed.sel.atoms = new Set(doc.atoms.keys()); s.ed.sel.bonds = new Set(doc.bonds.keys());
      s.run('h', true);
      await new Promise((r) => setTimeout(r, 0));
      expect([front, undone, s.flips()]).toEqual([front, 0, 1]);
    }
  });
});

describe('the enantiomer note after a plain Flip', () => {
  it('is not shown when the flip was undone before the engine answered', async () => {
    const mainSrc = readFileSync(`${process.cwd()}/src/main.ts`, 'utf8').replace(/\r\n/g, '\n');
    const at = mainSrc.indexOf('function flipped(');
    const js = ts.transpileModule(mainSrc.slice(at, mainSrc.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const doc = drawn('[C@@H]([C@H](C(=O)O)O)(C(=O)O)O');
    const notes: string[] = [];
    const deps = { doc, deckNow: () => null, undo: () => doc.undo(), flash: (s: string) => { notes.push(s); }, WHY: { flip: 'nothing' } };
    const flipped = new Function(...Object.keys(deps), `${js}; return flipped;`)(...Object.values(deps)) as (r: boolean | 'stereo', other?: Promise<boolean>) => void;
    let answer!: (yes: boolean) => void;
    const other = new Promise<boolean>((r) => { answer = r; });
    // (the flip's own undo step)
    doc.edit('Flip Horizontal', () => doc.addAtom(0, 0, 6));
    flipped('stereo', other);
    // (undone before the answer)
    doc.undo();
    answer(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(notes).toEqual([]);
  });
});

describe('Flip, Preserve Stereochemistry on a Haworth ring keeps a group atom\'s 3-D place in step', () => {
  it('a group atom with a stored 3-D place: its x and y there move with it', () => {
    const doc = template('b-glc');
    const ringAtoms = new Set<number>();
    for (const b of doc.bonds.values()) if (b.display === 'bold') { ringAtoms.add(b.a1); ringAtoms.add(b.a2); }
    const group = [...doc.atoms.values()].find((a) => !ringAtoms.has(a.id) && doc.adj.get(a.id)!.length === 1 && [...doc.adj.get(a.id)!].some((x) => { const b = doc.bonds.get(x)!; return ringAtoms.has(b.a1) || ringAtoms.has(b.a2); }))!;
    expect(group).toBeDefined();
    doc.bulk(() => doc.updateAtom(group.id, { xyz: [group.x, group.y, 3] }));
    const ed = editorOf(doc);
    ed.sel.atoms = new Set(doc.atoms.keys()); ed.sel.bonds = new Set(doc.bonds.keys());
    ed.flip('h', true);
    const a = doc.atoms.get(group.id)!;
    expect(a.xyz![0]).toBeCloseTo(a.x, 6);
    expect(a.xyz![1]).toBeCloseTo(a.y, 6);
    expect(a.xyz![2]).toBe(3);
  });
});

describe('a typed ion grouped with a structure, recheck follow-up', () => {
  it('Mg²⁺ drawn and grouped with one Cl⁻ typed is MgCl₂: the grouped ion written twice, as a loose one is', async () => {
    // (magnesium chloride, PubChem CID 5360315, [Mg+2].[Cl-].[Cl-]; a salt is neutral, IUPAC Gold Book)
    const mg = drawn('[Mg+2]');
    const c = center(mg);
    const cl = cap(mg, 'Cl-', c.x + 60, c.y);
    mg.bulk(() => { for (const a of mg.atoms.values()) mg.updateAtom(a.id, { grp: 7 }); mg.updateCaption(cl.id, { grp: 7 }); });
    expect(drawingSpecies(mg).map((s) => s.text)).toEqual(['Cl', 'Cl']);
    const smi = (await molSmiles(writeMolFile(mg).text))!;
    const want = RDKit.get_mol('[Mg+2].[Cl-].[Cl-]');
    try { expect(smi).toBe(want.get_smiles()); } finally { want.delete(); }
    expect(netCharge(writeMolFile(mg).text)).toBe(0);
  });
  it('NaCl grouped beside Mg²⁺ with one Br⁻ typed loose is NaCl and MgBr₂: the loose ion written twice, the grouped one once', async () => {
    // (sodium chloride, PubChem CID 5234, [Na+].[Cl-]; magnesium bromide, PubChem CID 522691,
    // [Mg+2].[Br-].[Br-]; each salt is neutral, IUPAC Gold Book)
    const doc = drawn('[Na+]');
    const na = [...doc.atoms.keys()];
    const c = center(doc);
    const cl = cap(doc, 'Cl-', c.x + 60, c.y);
    doc.bulk(() => { for (const id of na) doc.updateAtom(id, { grp: 7 }); doc.updateCaption(cl.id, { grp: 7 }); });
    drawn('[Mg+2]', c.x + 400, c.y, doc);
    cap(doc, 'Br-', c.x + 460, c.y);
    expect(drawingSpecies(doc).map((s) => s.text).sort()).toEqual(['Br', 'Br', 'Cl']);
    const smi = (await molSmiles(writeMolFile(doc).text))!;
    // (the two salts' SMILES as PubChem gives them, CID 5234 and CID 522691, side by side)
    const want = RDKit.get_mol('[Na+].[Cl-].[Mg+2].[Br-].[Br-]');
    try { expect(smi).toBe(want.get_smiles()); } finally { want.delete(); }
  });
  it('Mg²⁺ grouped with one Cl⁻ beside Na⁺ with one Br⁻ typed loose is MgCl₂ and NaBr: the grouped ion written twice, the loose one once', async () => {
    // (magnesium chloride, PubChem CID 5360315; sodium bromide, PubChem CID 253881, [Na+].[Br-])
    const doc = drawn('[Mg+2]');
    const mg = [...doc.atoms.keys()];
    const c = center(doc);
    const cl = cap(doc, 'Cl-', c.x + 60, c.y);
    doc.bulk(() => { for (const id of mg) doc.updateAtom(id, { grp: 7 }); doc.updateCaption(cl.id, { grp: 7 }); });
    drawn('[Na+]', c.x + 400, c.y, doc);
    cap(doc, 'Br-', c.x + 460, c.y);
    expect(drawingSpecies(doc).map((s) => s.text).sort()).toEqual(['Br', 'Cl', 'Cl']);
    expect(netCharge(writeMolFile(doc).text)).toBe(0);
  });
});

describe('the Haworth flip check in main.ts, recheck follow-up', () => {
  // main.ts's flipSelection, run on a deck whose history holds the drawing's steps and the notes' steps
  const mainSrc = readFileSync(`${process.cwd()}/src/main.ts`, 'utf8').replace(/\r\n/g, '\n');
  const at = mainSrc.indexOf('function flipSelection(');
  const js = ts.transpileModule(mainSrc.slice(at, mainSrc.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const deckRun = (over: Record<string, unknown> = {}) => {
    const doc = template('b-glc');
    const ed = editorOf(doc);
    const steps: string[] = [];
    let flips = 0;
    const real = ed.flip.bind(ed);
    ed.flip = ((...a: Parameters<Editor['flip']>) => { flips++; const r = real(...a); if (r) steps.push('flip'); return r; }) as Editor['flip'];
    // (a slide's notes typed and not yet saved: saving them is a step of the deck's history, as
    // main.ts flushNotes; Undo saves them first (settlePendingEdits), then takes back the deck's last step)
    const deck = { get historyLength() { return steps.length; } };
    const state = { pending: false, notesUndone: false };
    const settlePendingEdits = () => { if (state.pending) { state.pending = false; steps.push('notes'); } };
    const undo = () => { settlePendingEdits(); const last = steps.pop(); if (last === 'notes') state.notesUndone = true; else if (last) doc.undo(); };
    const said: string[] = [];
    let answer!: (yes: boolean) => void;
    const deps = {
      chem: { ready: true, molToSmiles: molSmiles }, doc, editor: ed,
      flipStructureAtoms, flipMolfile, flipMadeOtherMolecule, withFrameContents,
      flipChangedMolecule: () => new Promise<boolean>((r) => { answer = r; }),
      deckNow: () => deck, undo, settlePendingEdits, flash: (m: string) => { said.push(m); }, flipped: () => {},
      siActive: () => false, sheetActive: () => false, docActive: () => false,
      ...over,
    };
    const run = new Function(...Object.keys(deps), `${js}; return flipSelection;`)(...Object.values(deps)) as (axis: 'h' | 'v', keep: boolean) => void;
    ed.sel.atoms = new Set(doc.atoms.keys()); ed.sel.bonds = new Set(doc.bonds.keys());
    return { run, doc, state, steps, said, flips: () => flips, answer: (yes: boolean) => answer(yes) };
  };
  it('notes being typed when the flip is made are saved before it, so a flip the engine reads as another molecule is still undone and done again', async () => {
    const t = deckRun();
    t.state.pending = true;
    t.run('h', true);
    t.answer(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(t.state.notesUndone).toBe(false);
    expect(t.steps).toEqual(['notes', 'flip']);
    expect(t.flips()).toBe(2);
  });
  it('notes typed while the engine reads the flip are kept, and the flip is left with a note that it was not corrected', async () => {
    const t = deckRun();
    t.run('h', true);
    t.state.pending = true;
    t.answer(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(t.state.notesUndone).toBe(false);
    expect(t.steps).toEqual(['flip', 'notes']);
    expect(t.flips()).toBe(1);
    expect(t.said.join(' ')).toMatch(/not corrected/);
  });
  it('notes and text being typed on another slide or drawing shown by the time the engine answers are left as they are', async () => {
    for (const away of ['drawing', 'sheet'] as const) {
      const t = deckRun(away === 'sheet' ? { sheetActive: () => true } : {});
      t.run('h', true);
      // (another drawing in front, its notes still being typed; or a spreadsheet)
      if (away === 'drawing') Object.defineProperty(t.doc, 'contentsKey', { value: {}, configurable: true });
      t.state.pending = true;
      t.answer(true);
      await new Promise((r) => setTimeout(r, 0));
      expect(t.state.pending, away).toBe(true);
      expect(t.steps, away).toEqual(['flip']);
      expect(t.flips(), away).toBe(1);
      expect(t.said.join(' '), away).toMatch(/not corrected/);
    }
  });
  it('the 3-D Model\'s Place on Page saves edits being made before the rotation and before its check, as Undo does', () => {
    const b0 = mainSrc.indexOf('async function show3dModel(');
    const b = mainSrc.slice(b0, mainSrc.indexOf('\n}\n', b0));
    const rot = b.indexOf("doc.edit('3-D Rotation'");
    expect(b.lastIndexOf('settlePendingEdits();', rot)).toBeGreaterThan(b.indexOf('const was ='));
    expect(b.lastIndexOf('settlePendingEdits();', rot)).toBeLessThan(b.indexOf('const stepBefore = doc.topStep'));
    // (and before its check, only when the rotation is still the last step on the same drawing: checked
    // before they are saved, so another drawing's edits are left as they are, and again after)
    const still = 'if (!here.left() && placed !== stepBefore && doc.topStep === placed && deckNow()?.historyLength === history)';
    const check = b.indexOf(still, rot);
    expect(check).toBeGreaterThan(rot);
    expect(b.slice(rot, check)).not.toContain('settlePendingEdits();');
    expect(b.slice(check)).toContain(`${still} settlePendingEdits();\n        ${still} {\n          undo();`);
    const u0 = mainSrc.indexOf('function undo(): void {');
    expect(mainSrc.slice(u0, mainSrc.indexOf('\n}\n', u0)).split('\n')[1]).toContain('settlePendingEdits(');
  });
});

describe('Flip, Preserve Stereochemistry on a Haworth ring with a double bond off it, recheck follow-up', () => {
  it('mirrors a group joined by a double bond with the ring, as any group, so its E or Z stays as drawn; the rest is turned round', async () => {
    // (beta-D-glucopyranose's C5-C6 bond made double: an exocyclic enol C5=C6H-OH, its E or Z set by
    // the ring O5 and C4 on C5 against the OH on C6, a ring atom with no configuration to keep;
    // Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 17. A mirror image keeps E or Z.)
    const doc = template('b-glc');
    const c6 = [...doc.atoms.values()].find((a) => a.label === 'CH2OH')!;
    const toC5 = doc.bonds.get(doc.adj.get(c6.id)![0])!;
    const c5 = doc.atoms.get(toC5.a1 === c6.id ? toC5.a2 : toC5.a1)!;
    const L = doc.style.bondLength;
    let oId = 0;
    doc.bulk(() => {
      const x6 = c5.x + L * Math.sin(Math.PI / 6), y6 = c5.y - L * Math.cos(Math.PI / 6);
      doc.updateAtom(c6.id, { label: undefined, x: x6, y: y6 });
      oId = doc.addAtom(x6 + L * 0.87, y6 - L * 0.5, 8).id;
      doc.addBond(c6.id, oId);
      doc.updateBond(toC5.id, { order: 2 });
    });
    const before = (await molSmiles(writeMolFile(doc).text))!;
    expect(before).toMatch(/[/\\]/);
    const was = [c5, doc.atoms.get(c6.id)!, doc.atoms.get(oId)!].map((a) => ({ x: a.x, y: a.y }));
    const ed = editorOf(doc);
    ed.sel.atoms = new Set(doc.atoms.keys()); ed.sel.bonds = new Set(doc.bonds.keys());
    ed.flip('h', true);
    expect(ed.lastFlipHaworths).toBe(1);
    // (C6 and its O where the mirror puts them: as far left of C5 as they were right of it, at the same height)
    const now = [c5.id, c6.id, oId].map((id) => doc.atoms.get(id)!);
    for (const k of [1, 2]) {
      expect(now[k].x - now[0].x).toBeCloseTo(-(was[k].x - was[0].x), 6);
      expect(now[k].y - now[0].y).toBeCloseTo(was[k].y - was[0].y, 6);
    }
    expect(await molSmiles(writeMolFile(doc).text)).toBe(before);
  });
  it('turns a group joined to a ring carbon by a partial bond round with the others, as it does one joined by a single bond', () => {
    // (beta-D-glucopyranose's C5-C6 bond drawn as a partial bond, one forming or breaking in a transition
    // state: no double bond, so C5's CH2OH is turned round with C1's OH, both up as drawn, down after;
    // a Haworth projection as IUPAC-IUBMB, Nomenclature of Carbohydrates, 1996, 2-Carb-6.2)
    const doc = template('b-glc');
    const ch2oh = [...doc.atoms.values()].find((a) => a.label === 'CH2OH')!;
    const toC5 = doc.bonds.get(doc.adj.get(ch2oh.id)![0])!;
    const c5 = toC5.a1 === ch2oh.id ? toC5.a2 : toC5.a1;
    doc.bulk(() => doc.updateBond(toC5.id, { order: 0.5 }));
    const face = () => Math.sign(doc.atoms.get(ch2oh.id)!.y - doc.atoms.get(c5)!.y);
    expect(face()).toBe(-1);
    const ed = editorOf(doc);
    ed.sel.atoms = new Set(doc.atoms.keys()); ed.sel.bonds = new Set(doc.bonds.keys());
    ed.flip('h', true);
    expect(ed.lastFlipHaworths).toBe(1);
    expect(face()).toBe(1);
  });
});

describe('Flip, Preserve Stereochemistry on a Haworth ring with a ring sulfoxide, review follow-up', () => {
  it('turns an S=O on a ring sulfur round with the other groups: the sulfur is a stereocenter, so its configuration is kept', async () => {
    // (beta-D-glucopyranose with its ring O5 made S, a 5-thio sugar, and an O double-bonded to that S:
    // a sulfoxide's sulfur, with its lone pair, is a stereocenter that keeps its configuration
    // (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 14, chiral sulfoxides).
    // A ring carbon with an exocyclic double bond has no configuration.)
    const doc = template('b-glc');
    const ringAtoms = new Set<number>();
    for (const b of doc.bonds.values()) if (b.display === 'bold') { ringAtoms.add(b.a1); ringAtoms.add(b.a2); }
    const o5 = [...doc.atoms.values()].find((a) => a.z === 8 && [...doc.adj.get(a.id)!].filter((x) => { const b = doc.bonds.get(x)!; return doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!.z === 6; }).length === 2)!;
    expect(o5).toBeDefined();
    const L = doc.style.bondLength;
    let ox = 0;
    doc.bulk(() => {
      doc.updateAtom(o5.id, { z: 16, label: undefined });
      ox = doc.addAtom(o5.x, o5.y - L, 8).id;
      doc.updateBond(doc.addBond(o5.id, ox).id, { order: 2 });
    });
    // (each group on the same face as the others, as drawn: the O on S, C1's OH and C5's CH2OH all up,
    // y less than their ring atom's; a Haworth ring turned round has them all down, the sulfur's O too)
    const c1 = [...doc.adj.get(o5.id)!].map((x) => { const b = doc.bonds.get(x)!; return b.a1 === o5.id ? b.a2 : b.a1; }).find((id) => ringAtoms.has(id))!;
    const oh1 = [...doc.adj.get(c1)!].map((x) => { const b = doc.bonds.get(x)!; return b.a1 === c1 ? b.a2 : b.a1; }).find((id) => doc.atoms.get(id)!.z === 8 && id !== o5.id)!;
    const ch2oh = [...doc.atoms.values()].find((a) => a.label === 'CH2OH')!;
    const c5 = [...doc.adj.get(ch2oh.id)!].map((x) => { const b = doc.bonds.get(x)!; return b.a1 === ch2oh.id ? b.a2 : b.a1; })[0];
    const faces = () => ([[o5.id, ox], [c1, oh1], [c5, ch2oh.id]] as const).map(([r, g]) => Math.sign(doc.atoms.get(g)!.y - doc.atoms.get(r)!.y));
    expect(faces()).toEqual([-1, -1, -1]);
    const ed = editorOf(doc);
    ed.sel.atoms = new Set(doc.atoms.keys()); ed.sel.bonds = new Set(doc.bonds.keys());
    ed.flip('h', true);
    expect(ed.lastFlipHaworths).toBe(1);
    expect(faces()).toEqual([1, 1, 1]);
  });
});
