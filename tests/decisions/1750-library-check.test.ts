// @vitest-environment jsdom
//
// Decision (#1750): Chemistry > Compound Library > Check Library lists the compounds older versions saved
// without their racemic or relative stereo, or with a numbered repeat group counted once, and repairs only
// the ones left checked. A library shared with older versions is changed by nothing else.
//
// Formulas from PubChem: 2-butanol C4H10O (CID 6568), hexane C6H14 (CID 8058), propane C3H8 (CID 6334),
// pentane C5H12 (CID 8003).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import type { RDKitModule } from '@rdkit/rdkit';
import { Doc } from '../../src/model';
import { addChiralFlag } from '../../src/chem/chiral-flag';
import { bracketsAround } from '../../src/objects';
import { respond } from '../../src/worker/chem-respond';
import { firstVersions, foundIn, foundInFile, type Found } from '../../src/library/structures';
import { checkCompounds, combineCompounds, repairCompounds, undoRepair, type CheckDeps } from '../../src/library/check';
import { cleanCompound, emptyLibrary, type LibCompound, type LibraryData } from '../../src/library/library';
import type { Library } from '../../src/library/library-store';
import { CompoundLibraryWindow, type CompoundLibraryHost, type StructureIn } from '../../src/ui/compound-library';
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
  const mb = old ? firstVersions(d, f.atoms).at(-1)! : f.molblock, r = read([mb])[0];
  // (the older versions kept the atoms, bonds and flag, and no brackets)
  const c = d.contents();
  return cleanCompound({ id, smiles: r.smiles, molfile: mb, formula: r.formula, mw: r.mw, drawing: { ...c, shapes: c.shapes.filter((s) => s.kind !== 'bracket') }, added: 1, modified: 1, ...more })!;
}
const FILE = 'C:\\Work\\scheme.cdxml';
const seenIn = (path = FILE, label?: string) => ({ files: [{ path, at: 1, ...(label ? { label } : {}) }] });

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
  it('lists a racemate and a relative configuration saved as plain SMILES, and no other entry', async () => {
    const old = [entry('rac', butanol('Racemic'), true), entry('rel', butanol('Relative'), true), entry('abs', butanol('Absolute'), true), entry('plain', butanol(), true), entry('new', butanol('Racemic'), false)];
    expect(old[0].smiles).not.toContain('|');
    const got = await checkCompounds(old, deps());
    expect(got.problems.map((p) => [p.id, p.kind])).toEqual([['rac', 'stereo'], ['rel', 'stereo']]);
    // (what this version saves for the same drawing)
    expect(got.problems[0].now.smiles).toBe(old[4].smiles);
    expect(got.problems[0].now.formula).toBe('C4H10O');
    expect([got.unread, got.unsure]).toEqual([[], []]);
  });

  it('finds a lost repeat count in a file the compound is in', async () => {
    const old = entry('a', chains('4'), true, seenIn());
    expect(old.formula).toBe('C3H8');
    const { problems } = await checkCompounds([old], deps({ [FILE]: chains('4') }));
    expect(problems.map((p) => [p.id, p.kind, p.now.formula, p.file])).toEqual([['a', 'repeat', 'C6H14', FILE]]);
  });

  it('leaves alone a compound that is in the file as itself, one in no file, and says which files it could not read', async () => {
    const real = entry('a', chains(undefined), true, seenIn()), none = entry('b', chains('4'), true);
    expect((await checkCompounds([real, none], deps({ [FILE]: chains('4', undefined) })))).toEqual({ problems: [], unread: [], unsure: [] });
    expect((await checkCompounds([real], deps())).unread).toEqual([FILE]);
  });

  it('does not choose between two repeat groups an entry may be', async () => {
    const got = await checkCompounds([entry('a', chains('4'), true, seenIn())], deps({ [FILE]: chains('4', '3') }));
    expect(got).toEqual({ problems: [], unread: [], unsure: [{ id: 'a', file: FILE }] });
  });
});

describe('decision: Check Library repairs only the compounds chosen', () => {
  const byId = (l: LibraryData) => new Map(l.compounds.map((c) => [c.id, c]));

  it('combines one with the same compound added since, keeping what both have, and takes it back', async () => {
    const old = entry('old', butanol('Racemic'), true, { label: '1a', name: '2-butanol', tags: ['x'], notes: 'one', ...seenIn() });
    const added = entry('new', butanol('Racemic'), false, { label: '7', name: 'sec-butanol', tags: ['y'], notes: 'two', ...seenIn('C:\\Work\\b.cdxml') });
    const rel = entry('rel', butanol('Relative'), true);
    const lib = library(old, added, rel);
    const { problems } = await checkCompounds(lib.compounds, deps());
    const r = repairCompounds(lib, problems.filter((p) => p.id === 'old'), byId(lib), 100);
    expect(r.ids).toEqual(['old']);
    expect(r.lib.compounds.map((c) => c.id)).toEqual(['old', 'rel']);
    expect(r.lib.compounds[1]).toBe(rel);
    expect(r.lib.deleted).toEqual({ new: 100 });
    const [one] = r.lib.compounds;
    expect(one).toMatchObject({ smiles: added.smiles, label: '1a', name: '2-butanol', tags: ['x', 'y'], notes: 'one\n\ntwo', modified: 100 });
    expect(one.synonyms).toEqual(['sec-butanol', '7']);
    expect(one.files.map((f) => f.path).sort()).toEqual(['C:\\Work\\b.cdxml', FILE]);
    const back = undoRepair(r.lib, r.done, 200);
    expect(back.deleted).toEqual({});
    expect(byId(back).get('old')).toEqual({ ...old, modified: 200 });
    expect(byId(back).get('new')).toEqual({ ...added, modified: 200 });
    // (one changed since stays as it is)
    const changed = { ...r.lib, compounds: r.lib.compounds.map((c) => (c.id === 'old' ? { ...c, name: 'B', modified: 150 } : c)) };
    expect(undoRepair(changed, r.done, 200)).toBe(changed);
  });

  it('leaves an entry changed since the check alone', async () => {
    const lib = library(entry('old', butanol('Racemic'), true)), { problems } = await checkCompounds(lib.compounds, deps());
    const now = { ...lib, compounds: [{ ...lib.compounds[0], smiles: 'C' }] };
    expect(repairCompounds(now, problems, byId(lib)).lib).toBe(now);
  });

  it('keeps a second CAS number and the spectra of both', () => {
    const a = entry('a', butanol(), false, { cas: '78-92-2' }), b = { ...a, id: 'b', cas: '14898-79-4', spectra: [{ id: 's', text: 't' }] as never };
    const c = combineCompounds(a, b, 5);
    expect([c.cas, c.synonyms, c.spectra?.length]).toEqual(['78-92-2', ['14898-79-4'], 1]);
  });

  it('asks in a window, repairs what is left checked, and offers Undo', async () => {
    const lib = { now: library(entry('rac', butanol('Racemic'), true, { name: 'Racemate' }), entry('rel', butanol('Relative'), true, { name: 'Relative one' })) };
    const store = { load: async () => {}, get now() { return lib.now; }, change: (f: (l: LibraryData) => LibraryData) => { lib.now = f(lib.now); }, onChange: () => () => {}, subscribe: () => () => {} } as unknown as Library;
    const flash = vi.fn<CompoundLibraryHost['flash']>();
    const w = new CompoundLibraryWindow(store, { flash, check: (c: readonly LibCompound[]) => checkCompounds(c, deps()), fileName: () => '', picture: async () => null, insertsInto: () => null } as unknown as CompoundLibraryHost);
    await w.open();
    const before = lib.now, going = w.check();
    const boxes = () => [...document.querySelectorAll<HTMLInputElement>('.library-check input[type=checkbox]')];
    await vi.waitFor(() => expect(boxes()).toHaveLength(2));
    expect(boxes().every((b) => b.checked)).toBe(true);
    expect(document.querySelector('.library-check')!.textContent).toContain('Racemate: racemic or relative stereo lost');
    expect(lib.now).toBe(before);
    boxes()[1].click();
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Repair')!.click();
    await going;
    expect(lib.now.compounds.map((c) => c.smiles.includes('|'))).toEqual([true, false]);
    expect(lib.now.compounds[1]).toBe(before.compounds[1]);
    const [said, , undo] = flash.mock.calls.at(-1)!;
    expect(said).toBe('Repaired 1 compound.');
    undo!.run();
    expect(lib.now.compounds[0].smiles).toBe(before.compounds[0].smiles);
    // (a library with nothing to repair says so)
    lib.now = library(entry('new', butanol('Racemic'), false));
    const again = w.check();
    await vi.waitFor(() => expect(document.body.textContent).toContain('No compounds to repair were found.'));
    [...document.querySelectorAll('button')].filter((b) => b.textContent === 'Close').at(-1)!.click();
    await again;
  }, 30000);
});
