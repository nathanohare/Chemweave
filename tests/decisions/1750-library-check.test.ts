// @vitest-environment jsdom
//
// Decision (#1750): Chemistry > Compound Library > Check Library lists the compounds older versions saved
// without their racemic or relative stereo, or with a numbered repeat group counted once, and repairs only
// the ones left checked. A library shared with older versions is changed by nothing else.
//
// Formulas from PubChem: 2-butanol C4H10O (CID 6568), hexane C6H14 (CID 8058), propane C3H8 (CID 6334).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import type RDKitModule from '@rdkit/rdkit';
import { Doc } from '../../src/model';
import { addChiralFlag } from '../../src/chem/chiral-flag';
import { bracketsAround } from '../../src/objects';
import { respond } from '../../src/worker/chem-respond';
import { foundIn, foundInFile, type Found } from '../../src/library/structures';
import { checkCompounds, type CheckDeps } from '../../src/library/check';
import { repairCompounds, undoRepair } from '../../src/library/repair';
import { cleanCompound, emptyLibrary, mergeLibraries, noteMentions, type LibCompound, type LibraryData } from '../../src/library/library';
import type { Library } from '../../src/library/library-store';
import { CompoundLibraryWindow, type CompoundLibraryHost, type StructureIn } from '../../src/ui/compound-library';
import { toMolfile } from '../../src/chem/molfile';
import { structureDoc } from '../../src/sheet/structure-doc';
import { ACS_1996 } from '../../src/style';
import { writeCdxml } from '../../src/io/cdxml-write';

let R: RDKitModule;
beforeAll(async () => {
  R = await (createRequire(import.meta.url)('@rdkit/rdkit') as () => Promise<RDKitModule>)();
  Element.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  const p = HTMLDialogElement.prototype;
  p.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  p.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  p.close ??= function (this: HTMLDialogElement, v?: string) { this.removeAttribute('open'); if (v !== undefined) this.returnValue = v; this.dispatchEvent(new Event('close')); };
}, 60000);
afterEach(() => document.body.replaceChildren());

type Read = { smiles: string; formula: string; mw: number; error?: string };
const read = (mbs: string[]): Read[] => (mbs.length ? (respond(R, { type: 'analyze', id: 1, mols: mbs.map((molblock) => ({ molblock, map: [] })) } as never) as unknown as { results: Read[] }).results : []);

/** 2-Butanol with a wedge to its OH, and a chiral flag. */
function butanol(flag?: 'Racemic' | 'Relative' | 'Absolute'): Doc {
  const d = new Doc();
  d.edit('Draw', () => {
    const c = d.addAtom(0, 0), o = d.addAtom(0, -14.4, 8), a = d.addAtom(-12.5, 7.2), b = d.addAtom(12.5, 7.2), e = d.addAtom(25, 0);
    d.addBond(c.id, o.id, 1, 'wedge'); d.addBond(c.id, a.id); d.addBond(c.id, b.id); d.addBond(b.id, e.id);
    if (flag) addChiralFlag(d, [c.id, o.id, a.id, b.id, e.id], flag);
  });
  return d;
}
/** CH3–CH2–CH3, its CH2 in brackets repeated `count` times (none: propane as drawn), one for each count, far apart. */
function chains(...counts: (string | undefined)[]): Doc {
  const d = new Doc();
  d.edit('Draw', () => counts.forEach((count, i) => {
    const y = i * 200;
    const [a, b, c] = [d.addAtom(0, y), d.addAtom(12.5, y + 7.2), d.addAtom(25, y)];
    d.addBond(a.id, b.id); d.addBond(b.id, c.id);
    if (!count) return;
    const [l, r] = bracketsAround({ x1: 7, y1: y - 6, x2: 18, y2: y + 14 }, 'square');
    d.addShape(l); d.addShape({ ...r, repeat: count });
  }));
  return d;
}

/** An entry as an older version saved it (`old`), or as this one does. */
function entry(id: string, d: Doc, old: boolean, more: Partial<LibCompound> = {}): LibCompound {
  const [f] = foundIn(d, { kind: 'drawing' });
  const c = d.contents();
  // (versions 0.1.178 to 0.1.349 kept a structure's atoms and bonds: no chiral flag, no brackets)
  if (old) { c.shapes = []; }
  const bare = structureDoc(c, ACS_1996), mb = old ? toMolfile(bare, f.atoms).molblock : f.molblock, r = read([mb])[0];
  return cleanCompound({ id, smiles: r.smiles, molfile: mb, formula: r.formula, mw: r.mw, drawing: c, added: 1, modified: 1, ...more })!;
}
const FILE = 'C:\\Work\\scheme.cdxml';
const seenIn = (path = FILE, label?: string) => ({ files: [{ path, seen: 1, ...(label ? { label } : {}) }] });

const structure = async (d: Doc, part: { atoms: number[] }): Promise<StructureIn | null> => {
  const f = foundIn(d, { kind: 'drawing' }).find((x) => x.atoms[0] === part.atoms[0]), r = f && read([f.molblock])[0];
  return f && r ? { molfile: f.molblock, smiles: r.smiles, formula: r.formula, mw: r.mw, drawing: d.contents() } : null;
};
const deps = (files: Record<string, Doc> = {}): CheckDeps => ({
  smiles: async (mbs) => read(mbs).map((r) => (r.error ? null : r.smiles)),
  structure,
  file: async (path): Promise<Found[]> => {
    if (!files[path]) throw new Error('not there');
    return foundInFile(new TextEncoder().encode(writeCdxml(files[path])), path, {} as never);
  },
});
const library = (...compounds: LibCompound[]): LibraryData => ({ ...emptyLibrary(), compounds });

describe('decision: Check Library finds the compounds older versions saved as another', () => {
  const none = { problems: [], unread: [], unsure: [], damaged: [] };

  it('finds a racemate and a relative configuration in the file they are drawn in, and lists no other entry', async () => {
    const files: Record<string, Doc> = { rac: butanol('Racemic'), rel: butanol('Relative'), abs: butanol('Absolute'), plain: butanol() };
    const paths = Object.fromEntries(Object.keys(files).map((k) => [k, `C:\\Work\\${k}.cdxml`]));
    const old = Object.entries(files).map(([k, d]) => entry(k, d, true, seenIn(paths[k])));
    const now = entry('new', files.rac, false, seenIn(paths.rac));
    expect(old[0].smiles).not.toContain('|');
    const got = (await checkCompounds([...old, now], deps(Object.fromEntries(Object.entries(files).map(([k, d]) => [paths[k], d])))))!;
    expect(got.problems.map((p) => [p.id, p.kind, p.doubt])).toEqual([['rac', 'stereo', undefined], ['rel', 'stereo', undefined]]);
    // (what this version saves for the same drawing)
    expect(got.problems[0].now.smiles).toBe(now.smiles);
    expect(got.problems[0].now.formula).toBe('C4H10O');
    expect([got.unread, got.unsure, got.damaged]).toEqual([[], [], []]);
  });

  it('finds racemic marks on the atoms from the entry itself', async () => {
    const d = butanol();
    d.edit('Mark', () => d.updateAtom([...d.atoms.keys()][0], { enhStereo: { type: 'and', group: 1 } }));
    const got = (await checkCompounds([entry('a', d, true)], deps()))!;
    expect(got.problems.map((p) => [p.id, p.kind])).toEqual([['a', 'stereo']]);
  });

  it('leaves a racemate unchecked where the entry says it is one enantiomer', async () => {
    const f = { [FILE]: butanol('Racemic') }, old = entry('a', butanol('Racemic'), true, seenIn());
    const doubt = async (more: Partial<LibCompound>) => (await checkCompounds([{ ...old, ...more }], deps(f)))!.problems.map((p) => p.doubt);
    for (const name of ['(S)-butan-2-ol', '(+)-2-butanol', '(2S)-butan-2-ol', 'S-2-butanol', 'l-2-butanol', '(2′S)-x', '(3aR,7aS)-x', '(3′aR)-x', '(2E,4S)-x', '[1E,2R]-x', '(αS)-x', 'levomenthol']) expect(await doubt({ name }), name).toEqual(["its name may be the compound's it is saved as"]);
    expect(await doubt({ cas: '4221-99-2' })).toEqual(["its CAS number may be the compound's it is saved as"]);
    expect(await doubt({ drawing: butanol('Absolute').contents() })).toEqual(['it has a chiral flag of its own']);
    const abs = butanol();
    abs.edit('Mark', () => abs.updateAtom([...abs.atoms.keys()][0], { enhStereo: { type: 'abs' } }));
    expect(await doubt({ drawing: abs.contents() })).toEqual(['atoms of it are marked absolute']);
    for (const name of ['sec-butanol', '(RS)-butan-2-ol', '(2R*,3R*)-x', '(2E,4E)-x', '(1RS,2SR)-x', '(±)-2-butanol', 'tert-butyl alcohol']) expect(await doubt({ name }), name).toEqual([undefined]);
  });

  it('gives a repeat group in the file before the marks on its atoms', async () => {
    const d = chains('4');
    d.edit('Mark', () => { const [a, b] = [...d.atoms.values()], o = d.addAtom(a.x, a.y - 14.4, 8), m = d.addAtom(a.x - 12.5, a.y + 7.2); d.addBond(a.id, o.id, 1, 'wedge'); d.addBond(a.id, m.id); d.updateAtom(a.id, { enhStereo: { type: 'and', group: 1 } }); void b; });
    const got = (await checkCompounds([entry('a', d, true, seenIn())], deps({ [FILE]: d })))!;
    // (2-heptanol, C7H16O: PubChem CID 10976)
    expect(got.problems.map((p) => [p.id, p.kind, p.now.formula])).toEqual([['a', 'repeat', 'C7H16O']]);
  });

  it('leaves an SD file\'s compounds alone, whose wedges got a flag as they were read', async () => {
    const c = entry('sd', butanol(), false);
    expect(await checkCompounds([{ ...c, drawing: butanol('Racemic').contents() }], deps())).toEqual(none);
  });

  it('finds a lost repeat count in a file the compound is in, wherever it is drawn there', async () => {
    const old = entry('a', chains('4'), true, seenIn());
    expect(old.formula).toBe('C3H8');
    const { problems } = (await checkCompounds([old], deps({ [FILE]: chains('4') })))!;
    expect(problems.map((p) => [p.id, p.kind, p.now.formula, p.file, p.doubt])).toEqual([['a', 'repeat', 'C6H14', FILE, undefined]]);
    // (two in the file: the one drawn as it is)
    const bent = chains('3');
    bent.edit('Move', () => { const a = [...bent.atoms.values()][0]; bent.updateAtom(a.id, { x: a.x - 3, y: a.y + 4 }); });
    const second = (await checkCompounds([entry('b', bent, true, seenIn())], deps({ [FILE]: chains('4'), 'C:\\Work\\b.cdxml': bent })))!;
    expect(second.problems.map((p) => p.doubt)).toEqual(['it is drawn otherwise in the file, so it may be another compound seen there']);
  });

  it('does not offer to change a compound without saying so where it may be right', async () => {
    // (propane by name, and a file where older versions read CH3-[CH2]4-CH3 as it)
    const shape = chains(undefined);
    shape.edit('Move', () => { const a = [...shape.atoms.values()][0]; shape.updateAtom(a.id, { x: a.x - 3, y: a.y + 4 }); });
    const file = { [FILE]: chains('4') };
    const doubt = async (c: LibCompound) => (await checkCompounds([c], deps(file)))!.problems.map((p) => p.doubt);
    expect(await doubt(entry('a', shape, false, seenIn()))).toEqual([expect.stringContaining('drawn otherwise')]);
    expect(await doubt(entry('a', chains('4'), true, { ...seenIn(), name: 'propane' }))).toEqual([expect.stringContaining('its name may be')]);
    expect(await doubt(entry('a', chains('4'), true, { files: [...seenIn().files, ...seenIn('D:\\gone.cdxml').files] }))).toEqual([expect.stringContaining('not all of its files')]);
  });

  it('leaves a lost repeat count unchecked where another name of the entry may be right', async () => {
    const old = { ...entry('a', chains('4'), true, seenIn()), synonyms: ['propane'] };
    const got = (await checkCompounds([old], deps({ [FILE]: chains('4') })))!;
    expect(got.problems.map((p) => [p.kind, p.doubt])).toEqual([['repeat', "its name may be the compound's it is saved as"]]);
  });

  it('leaves alone a compound that is in the file as itself, one in no file, and says which files it could not read', async () => {
    const shape = chains(undefined);
    shape.edit('Move', () => { const a = [...shape.atoms.values()][0]; shape.updateAtom(a.id, { x: a.x - 3, y: a.y + 4 }); });
    const both = chains('4', undefined), real = entry('a', shape, true, seenIn()), nowhere = entry('b', chains('4'), true);
    expect(await checkCompounds([real, nowhere], deps({ [FILE]: both }))).toEqual(none);
    expect((await checkCompounds([real], deps()))!.unread).toEqual([FILE]);
  });

  it('does not choose between two structures an entry may be, and goes on past a damaged one', async () => {
    const bad = { ...entry('bad', butanol(), true), drawing: { atoms: [{}], bonds: [] } as never };
    const got = await checkCompounds([bad, entry('a', chains('4'), true, seenIn())], deps({ [FILE]: chains('4', '3') }));
    expect(got).toEqual({ ...none, unsure: [{ id: 'a', file: FILE }], damaged: ['bad'] });
  });

  it('stops when asked', async () => {
    expect(await checkCompounds([entry('a', butanol(), true)], { ...deps(), progress: () => false })).toBeNull();
  });
});

describe('decision: Check Library repairs only the compounds chosen', () => {
  const byId = (l: LibraryData) => new Map(l.compounds.map((c) => [c.id, c]));
  const RAC = 'C:\\Work\\rac.cdxml', REL = 'C:\\Work\\rel.cdxml';
  const files = () => ({ [RAC]: butanol('Racemic'), [REL]: butanol('Relative') });

  it('keeps the other entry of the same compound, stays when copies are merged, and is taken back', async () => {
    const old = entry('old', butanol('Racemic'), true, { label: '1a', name: '2-butanol', tags: ['x'], notes: 'one', modified: 500, ...seenIn(RAC) });
    const added = entry('new', butanol('Racemic'), false, { label: '7', notes: 'two' }), rel = entry('rel', butanol('Relative'), true, seenIn(REL));
    const lib = library(old, added, rel);
    const { problems } = (await checkCompounds(lib.compounds, deps(files())))!;
    expect(problems.map((p) => p.id)).toEqual(['old', 'rel']);
    // (the old one was changed by a computer whose clock is ahead)
    const r = repairCompounds(lib, problems, new Set(['old']), byId(lib), 100);
    expect(r.done.map((x) => x.was)).toEqual([old]);
    expect(r.lib.compounds.slice(1)).toEqual([added, rel]);
    expect(r.lib.deleted).toEqual({});
    expect(r.lib.compounds[0]).toMatchObject({ id: 'old', smiles: added.smiles, label: '1a', name: '2-butanol', tags: ['x'], notes: 'one', modified: 501 });
    expect(byId(mergeLibraries(lib, r.lib)).get('old')).toEqual(r.lib.compounds[0]);
    // (a file it was seen in since the repair is kept when it is undone)
    const later = noteMentions(r.lib, 'C:\\Work\\c.cdxml', [{ smiles: added.smiles }], 1000), back = undoRepair(later, r.done, 200);
    expect(back.left).toBe(0);
    expect(back.lib.compounds[0]).toEqual({ ...old, files: later.compounds[0].files, modified: 502 });
    expect(byId(mergeLibraries(r.lib, back.lib)).get('old')!.smiles).toBe(old.smiles);
  });

  it('undoes the rest where one was changed since', async () => {
    const lib = library(entry('a', butanol('Racemic'), true, seenIn(RAC)), entry('b', butanol('Relative'), true, seenIn(REL)));
    const { problems } = (await checkCompounds(lib.compounds, deps(files())))!;
    const r = repairCompounds(lib, problems, new Set(['a', 'b']), byId(lib), 100);
    const changed = { ...r.lib, compounds: r.lib.compounds.map((c) => (c.id === 'a' ? { ...c, name: 'B', modified: 150 } : c)) };
    const back = undoRepair(changed, r.done, 200);
    expect(back.left).toBe(1);
    expect(byId(back.lib).get('a')!.name).toBe('B');
    expect(byId(back.lib).get('b')!.smiles).toBe(lib.compounds[1].smiles);
  });

  it('leaves an entry changed since the check alone', async () => {
    const lib = library(entry('old', butanol('Racemic'), true, seenIn(RAC))), { problems } = (await checkCompounds(lib.compounds, deps(files())))!;
    for (const change of [{ smiles: 'C' }, { notes: 'more', modified: 7 }]) {
      const now = { ...lib, compounds: [{ ...lib.compounds[0], ...change }] };
      expect(repairCompounds(now, problems, new Set(['old']), byId(lib))).toEqual({ lib: now, done: [] });
    }
  });

  it('asks in a window, repairs what is left checked, and keeps Undo Repair in the library\'s window', async () => {
    const lib = { now: library(entry('rac', butanol('Racemic'), true, { name: 'Racemate', ...seenIn(RAC) }), entry('rel', butanol('Relative'), true, { name: 'Relative one', ...seenIn(REL) })) };
    let reloads = 0, unread = '', meanwhile: (() => void) | null = null;
    const store = { load: async () => {}, reload: async () => { reloads++; meanwhile?.(); meanwhile = null; }, get unreadWhy() { return unread; }, get now() { return lib.now; }, change: (f: (l: LibraryData) => LibraryData) => { lib.now = f(lib.now); }, onChange: () => () => {} } as unknown as Library;
    const w = new CompoundLibraryWindow(store, { flash: () => {}, check: (c: readonly LibCompound[]) => checkCompounds(c, deps(files())), picture: async () => null, insertsInto: () => null } as unknown as CompoundLibraryHost);
    await w.open();
    const undo = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Undo Repair')!, said = () => document.querySelector('.compound-library .window-note, dialog .window-note')?.textContent;
    expect(undo.hidden).toBe(true);
    const before = lib.now, going = w.check();
    const boxes = () => [...document.querySelectorAll<HTMLInputElement>('.library-check input[type=checkbox]')];
    await vi.waitFor(() => expect(boxes()).toHaveLength(2), 10000);
    expect(boxes().every((b) => b.checked)).toBe(true);
    expect(document.querySelector('.library-check')!.textContent).toContain('Racemate: racemic or relative stereo lost');
    expect(lib.now).toBe(before);
    boxes()[1].click();
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Repair')!.click();
    await going;
    expect(lib.now.compounds.map((c) => c.smiles.includes('|'))).toEqual([true, false]);
    expect(lib.now.compounds[1]).toBe(before.compounds[1]);
    expect(said()).toBe('Repaired 1 compound.');
    expect(undo.hidden).toBe(false);
    // (a library that can't be read is left alone, and the repair can be undone later)
    const repaired = lib.now;
    unread = 'Your library could not be read: the file is locked';
    undo.click();
    await vi.waitFor(() => expect(said()).toBe('Your library could not be read: the file is locked. Nothing was changed.'));
    await w.check();
    expect([lib.now, undo.hidden]).toEqual([repaired, false]);
    unread = '';
    undo.click();
    await vi.waitFor(() => expect([said(), undo.hidden]).toEqual(['The repair was undone.', true]));
    expect(lib.now.compounds[0].smiles).toBe(before.compounds[0].smiles);
    expect(reloads).toBe(5);
    // (repaired again, then changed on another computer: read first, so its change stays)
    const twice = w.check();
    await vi.waitFor(() => expect(boxes()).toHaveLength(2), 10000);
    boxes()[1].click();
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Repair')!.click();
    await twice;
    meanwhile = () => { lib.now = { ...lib.now, compounds: lib.now.compounds.map((c, i) => (i ? c : { ...c, name: 'Renamed there', modified: c.modified + 5 })) }; };
    undo.click();
    await vi.waitFor(() => expect(said()).toBe("The repair can't be undone: the compounds changed since."));
    expect(lib.now.compounds[0].name).toBe('Renamed there');
    // (a library with nothing to repair says so)
    lib.now = library(entry('new', butanol('Racemic'), false));
    const again = w.check();
    await vi.waitFor(() => expect(document.body.textContent).toContain('No compounds to repair were found.'), 10000);
    [...document.querySelectorAll('button')].filter((b) => b.textContent === 'Close').at(-1)!.click();
    await again;
  }, 30000);
});
