// @vitest-environment jsdom
//
// Coordination batch 824: chemistry file format low-severity fixes (molfile, SD, KET, CML, MRV,
// CDXML, CIF and the windows that read them). One describe per topic; every chemistry value has its
// source in a comment beside it, never taken from running the code. Files are built here as text.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as labelsModule from '../src/chem/labels';
import { Doc } from '../src/model';
import {
  addMolfile, molfileQueryNotes, queryNotes, readCmlFile, readKet, readMolfile, readScene, sceneToDoc, writeCmlFile, writeKetFile, writeMrvFile,
  type FAtom, type FBond, type FMol, type FScene,
} from '../src/io/chem-formats';
import { readCdxml, skippedText } from '../src/io/cdxml';
import { drawingCounts } from '../src/workspace';
import { ACS_1996 } from '../src/style';
import { toMolfile } from '../src/chem/molfile';
import { labelSmiles } from '../src/chem/expand';
import { grow, orthogonalisation, MAX_ATOMS, type Structure } from '../src/chem/crystal';
import { repeatLabelPlace } from '../src/chem/polymer';
import { bracketsAround } from '../src/objects';
import { copySvg } from '../src/io/clipboard';
import { addStructures, CompoundLibraryWindow, type CompoundLibraryHost, type StructureIn } from '../src/ui/compound-library';
import { emptyLibrary, type LibraryData } from '../src/library/library';
import type { Library } from '../src/library/library-store';
import { askCrystal } from '../src/ui/crystal-dialog';
import { fittingZoom } from '../src/design/xray';

// (a wrapper that counts the calls and runs the real function: the window's drawing is the thing looked at)
vi.mock('../src/design/xray', async (orig) => {
  const m = await orig<typeof import('../src/design/xray')>();
  return { ...m, fittingZoom: vi.fn(m.fittingZoom) };
});
vi.mock('../src/render/picture', () => ({ recordPicture: () => ({}), pictureSvg: () => '<svg xmlns="http://www.w3.org/2000/svg"/>' }));

/** A context that takes any drawing call and does nothing (jsdom has no canvas). */
const nothingContext = (): unknown => {
  const ctx: unknown = new Proxy(function () {}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 0 }) : ctx), apply: () => ctx, set: () => true });
  return ctx;
};

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  (globalThis as { Path2D?: unknown }).Path2D ??= class { addPath() {} moveTo() {} lineTo() {} closePath() {} arc() {} rect() {} bezierCurveTo() {} quadraticCurveTo() {} };
  HTMLCanvasElement.prototype.getContext = (() => nothingContext()) as never;
  (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).setPointerCapture = () => {};
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});
afterEach(() => { vi.restoreAllMocks(); for (const d of document.querySelectorAll('dialog')) d.remove(); });

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await tick(10); };

/** A top-level function of main.ts made runnable, with what it uses from the rest of the app passed in (as tests/shell-mediums.test.ts does). */
async function mainFunction<T>(name: string, deps: Record<string, unknown>): Promise<T> {
  const { readFileSync } = await import('node:fs');
  const ts = (await import('typescript')).default;
  const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
  const plain = main.indexOf(`\nfunction ${name}(`), awaiting = main.indexOf(`\nasync function ${name}(`);
  const at = (plain >= 0 ? plain : awaiting) + 1;
  expect(at, name).toBeGreaterThan(0);
  const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}

/** A V3000 molfile of a carbon chain with these atom types (x = 1 Å apart), joined in order by these bond lines (type, then optional keys). */
function v3000(types: string[], bonds: string[] = types.slice(1).map(() => '1'), extra: string[] = []): string {
  return [
    '', '  made for a test', '', '  0  0  0     0  0            999 V3000',
    'M  V30 BEGIN CTAB',
    `M  V30 COUNTS ${types.length} ${bonds.length} 0 0 0`,
    'M  V30 BEGIN ATOM',
    ...types.map((t, i) => `M  V30 ${i + 1} ${t} ${i} 0 0 0`),
    'M  V30 END ATOM',
    'M  V30 BEGIN BOND',
    ...bonds.map((b, i) => `M  V30 ${i + 1} ${b.split(' ')[0]} ${i + 1} ${i + 2}${b.includes(' ') ? ' ' + b.slice(b.indexOf(' ') + 1) : ''}`),
    'M  V30 END BOND',
    ...extra,
    'M  V30 END CTAB',
    'M  END',
  ].join('\n');
}

describe('Atom lists and query bonds read from molfiles and KET files', () => {
  // (BIOVIA CTfile Formats, 2020, V3000 atom block: the atom type may be an atom list in square brackets; V2000 and V3000 bond
  // types 5 single or double, 6 single or aromatic, 7 double or aromatic and 8 any are query bonds; KET numbers them the same)
  it('reads a one-element V3000 atom list as that element, not as "Cl]"', () => {
    const mol = readMolfile(v3000(['C', '[Cl]']));
    expect(mol?.atoms.map((a) => a.sym)).toEqual(['C', 'Cl']);
    // (a list of one is not a loss)
    expect(readScene('mol', v3000(['C', '[Cl]']))?.queryAtoms).toBeUndefined();
  });

  it('says a V3000 atom list of several elements was read as its first, once for each', () => {
    const scene = readScene('mol', v3000(['C', '[N,O]', '[F,Cl,Br]']))!;
    expect(scene.mols[0].atoms.map((a) => a.sym)).toEqual(['C', 'N', 'F']);
    expect(scene.queryAtoms).toBe(2);
    expect(queryNotes(scene)).toEqual([expect.stringMatching(/^2 atom lists were read as their first element/)]);
  });

  it('says a query bond of a V3000 file was read as a single bond', () => {
    const scene = readScene('mol', v3000(['C', 'C', 'C', 'C'], ['5', '6', '7']))!;
    expect(scene.mols[0].bonds.map((b) => b.order)).toEqual([1, 1, 1]);
    expect(scene.queryBonds).toBe(3);
    expect(queryNotes(scene)[0]).toMatch(/^3 query bonds were read as single bonds/);
  });

  it('says a V2000 query bond, "any", was read as a single bond', () => {
    // propane's two carbons joined by bond type 8 (any); atom and bond lines laid out as CTfile V2000 says
    const atom = (x: number) => `${x.toFixed(4).padStart(10)}    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0`;
    const mol = ['', '  made for a test', '', '  2  1  0  0  0  0  0  0  0  0999 V2000', atom(0), atom(1), '  1  2  8  0', 'M  END'].join('\n');
    const scene = readScene('mol', mol)!;
    expect(scene.mols[0].bonds[0].order).toBe(1);
    expect(scene.queryBonds).toBe(1);
    expect(queryNotes(scene)[0]).toMatch(/^1 query bond was read as a single bond/);
  });

  it('says it for an atom list and a query bond in a KET file, and keeps a NOT list as its text', () => {
    const ket = JSON.stringify({
      root: { nodes: [{ $ref: 'mol0' }] },
      mol0: {
        type: 'molecule',
        atoms: [
          { label: 'C', location: [0, 0, 0] },
          { type: 'atom-list', elements: ['N', 'O'], location: [1, 0, 0] },
          { type: 'atom-list', elements: ['F', 'Cl'], notList: true, location: [2, 0, 0] },
        ],
        bonds: [{ type: 5, atoms: [0, 1] }, { type: 1, atoms: [1, 2] }],
      },
    });
    const scene = readScene('ket', ket)!;
    expect(scene.mols[0].atoms.map((a) => a.sym)).toEqual(['C', 'N', 'NOT [F,Cl]']);
    expect(scene.mols[0].atoms[2].label).toBe(true);
    // (the NOT list is kept as its text, not read as its first element, so it is said apart)
    expect(scene.queryAtoms).toBe(1);
    expect(scene.queryNotLists).toBe(1);
    expect(scene.queryBonds).toBe(1);
    expect(queryNotes(scene).join(' ')).toMatch(/1 atom list was read as its first element.*1 NOT atom list was kept as text/);
  });

  // (V2000 atom lists, BIOVIA CTfile Formats, 2020: the atom's symbol is L; an M  ALS line gives the atom, the count, T or
  // F for a NOT list and each element's symbol in four columns; the older atom list block, as many lines as the counts
  // line's third field, gives the atom, T or F, the count and each element's atomic number (7 nitrogen, 8 oxygen))
  const v2000 = (syms: string[], more: string[], lists = 0) => [
    '', '  made for a test', '',
    `${String(syms.length).padStart(3)}${String(syms.length - 1).padStart(3)}${String(lists).padStart(3)}  0  0  0  0  0  0  0999 V2000`,
    ...syms.map((sym, i) => `${i.toFixed(4).padStart(10)}    0.0000    0.0000 ${sym.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...syms.slice(1).map((_, i) => `${String(i + 1).padStart(3)}${String(i + 2).padStart(3)}  1  0`),
    ...more, 'M  END',
  ].join('\n');

  it('reads a V2000 atom list (M  ALS) as its first element and says so, not as a carbon labeled L', () => {
    const scene = readScene('mol', v2000(['C', 'L'], ['M  ALS   2  2 F N   O   ']))!;
    expect(scene.mols[0].atoms.map((a) => a.sym)).toEqual(['C', 'N']);
    expect(queryNotes(scene)).toEqual([expect.stringMatching(/^1 atom list was read as its first element/)]);
  });

  it('keeps a V2000 NOT list as its text, and reads the older atom list block too', () => {
    const not = readScene('mol', v2000(['C', 'L'], ['M  ALS   2  2 T N   O   ']))!;
    expect(not.mols[0].atoms[1]).toMatchObject({ sym: 'NOT [N,O]', label: true });
    expect(queryNotes(not)).toEqual(['1 NOT atom list was kept as text']);
    const old = readScene('mol', v2000(['C', 'L'], ['  2 F    2   7   8'], 1))!;
    expect(old.mols[0].atoms.map((a) => a.sym)).toEqual(['C', 'N']);
    expect(old.queryAtoms).toBe(1);
  });

  it('reads a V3000 list written with spaces as one list, the coordinates after it in place', () => {
    for (const list of ['NOT [N,O]', '[N, O]']) {
      const m = readMolfile(v3000(['C', list, 'C']))!;
      expect(m.atoms.map((a) => a.x)).toEqual([0, 1, 2]);
      expect(m.atoms[1].sym).toBe(list.startsWith('NOT') ? 'NOT [N,O]' : 'N');
    }
  });

  it('says an empty list was read as A, and reads a bracket never closed by its first element', () => {
    const empty = readScene('mol', v3000(['C', '[]']))!;
    expect(empty.mols[0].atoms[1].sym).toBe('A');
    expect(queryNotes(empty)).toEqual(['1 empty atom list was read as A, any atom']);
    expect(readMolfile(v3000(['C', '[N,O']))!.atoms[1].sym).toBe('N');
  });

  it('reads a KET atom list whose elements are not a list without stopping', () => {
    const ket = JSON.stringify({ root: { nodes: [{ $ref: 'mol0' }] }, mol0: { type: 'molecule', atoms: [{ type: 'atom-list', elements: 'NO', location: [0, 0, 0] }], bonds: [] } });
    expect(readScene('ket', ket)!.mols[0].atoms[0].sym).toBe('A');
  });

  it('says a pasted SD file\'s skipped record and its atom list in one message, neither replacing the other', async () => {
    // (pasteChemistry in main.ts, run with what it uses passed in: two records, one unreadable, one with an atom list)
    const sd = await import('../src/io/sd-paste');
    const chemFormats = await import('../src/io/chem-formats');
    const flashes: string[] = [];
    const doc = new Doc();
    const pasteChemistry = await mainFunction<(t: string) => Promise<boolean>>('pasteChemistry', {
      chem: { ready: true }, engineDownText: () => '', pastePoint: () => ({ x: 0, y: 0 }), isRxn: () => false, isReactionSmiles: () => false,
      pasteReaction: async () => true, sameDrawing: () => ({ left: () => false }), pastedRecords: sd.pastedRecords, pastedRecordsNote: sd.pastedRecordsNote,
      is3D: () => false, flatten3D: async () => ({}), flattenNote: () => '', cxSmiles: () => null, cxSmilesLeftOut: () => [], Doc, addMolfile,
      askStereoGroups: async () => 'renumber', addMolfileRow: sd.addMolfileRow, doc, editor: { placeClear: () => {} }, selectNewAtoms: () => {},
      queryNotes, molfileQueryNotes: chemFormats.molfileQueryNotes, keepPasteInside: async () => {}, placingPage: () => undefined,
      flash: (m: string) => flashes.push(m),
    });
    await pasteChemistry(`${v3000(['C', '[N,O]'])}\n$$$$\n\n  made for a test\n\n  not a counts line\nM  END\n$$$$\n`);
    expect(doc.atoms.size).toBe(2);
    expect(flashes, flashes.join(" / ")).toHaveLength(1);
    expect(flashes[0]).toMatch(/1 record could not be read as a structure.*1 atom list was read as its first element/);
  });

  it('says it when Batch Convert reads a molfile, and when an SD file opens as a sheet', async () => {
    const { readBatchFile } = await import('../src/io/batch-convert');
    const got = await readBatchFile('lists.mol', new TextEncoder().encode(v3000(['C', '[N,O]'])), { style: ACS_1996, smilesToMol: async () => null, molToSmiles: async () => null });
    expect(got.items).toHaveLength(1);
    expect(queryNotes(got.query ?? {})).toEqual([expect.stringMatching(/^1 atom list was read as its first element/)]);
    const { readSdf } = await import('../src/io/sheet-files');
    const { warnings } = readSdf(`${v3000(['C', '[N,O]'])}\n$$$$\n`, 'lists');
    expect(warnings.join(' ')).toMatch(/1 atom list was read as its first element/);
  });

  it('says it for a pasted molfile', () => {
    expect(molfileQueryNotes([v3000(['C', '[N,O]'], ['6'])]).join(' ')).toMatch(/1 atom list was read as its first element.*1 query bond was read as a single bond/);
    expect(molfileQueryNotes([v3000(['C', 'N'])])).toEqual([]);
  });

  it('says it for a file the command line reads', async () => {
    const { readDrawings } = await import('../src/cli/ops');
    const got = await readDrawings('lists.mol', new TextEncoder().encode(v3000(['C', '[N,O]'])));
    expect(got.unread.partial?.join(' ')).toMatch(/1 atom list was read as its first element/);
  });
});

describe('KET alias D and T', () => {
  // Deuterium is hydrogen of mass number 2 and tritium of 3 (IUPAC Red Book 2005, IR-3.3.2: the names D and T for 2H and 3H).
  const ket = (alias: string) => JSON.stringify({ root: { nodes: [{ $ref: 'mol0' }] }, mol0: { type: 'molecule', atoms: [{ label: 'C', alias, location: [0, 0, 0] }, { label: 'C', location: [1, 0, 0] }], bonds: [{ type: 1, atoms: [0, 1] }] } });

  it.each([['D', 2], ['T', 3]])('reads the alias %s as hydrogen of mass %i, not as a carbon labeled with it', (alias, mass) => {
    const scene = readKet(ket(alias))!;
    const a = scene.mols[0].atoms[0];
    expect([a.sym, a.iso, a.label]).toEqual(['H', mass, undefined]);
    const doc = sceneToDoc(scene, ACS_1996).doc;
    const drawn = [...doc.atoms.values()].find((x) => x.isotope === mass)!;
    expect([drawn.z, drawn.label]).toEqual([1, null]);
  });

  it('keeps the alias\'s mass when the atom also gives an isotope for its own element', () => {
    // (a carbon's isotope, 13, with the alias D: the atom is deuterium, mass 2; hydrogen has no isotope of mass 13)
    const text = JSON.stringify({ root: { nodes: [{ $ref: 'mol0' }] }, mol0: { type: 'molecule', atoms: [{ label: 'C', alias: 'D', isotope: 13, location: [0, 0, 0] }, { label: 'C', location: [1, 0, 0] }], bonds: [{ type: 1, atoms: [0, 1] }] } });
    const a = readKet(text)!.mols[0].atoms[0];
    expect([a.sym, a.iso]).toEqual(['H', 2]);
  });

  it('still keeps another alias as a label', () => {
    const a = readKet(ket('Boc'))!.mols[0].atoms[0];
    expect([a.sym, a.label]).toEqual(['Boc', true]);
  });
});

/** An object that counts how often its a and b are read. */
function counted<T extends { a: number; b: number }>(b: T, count: { reads: number }): T {
  let { a, b: e } = b;
  return Object.defineProperties({ ...b }, {
    a: { get: () => { count.reads++; return a; }, set: (v) => { a = v; }, enumerable: true },
    b: { get: () => { count.reads++; return e; }, set: (v) => { e = v; }, enumerable: true },
  });
}

describe('Reading a file with thousands of bonds takes time in proportion to them', () => {
  it('draws a chain of "either" double bonds, each end found without going through every bond', () => {
    // (a chain of n carbons, every other bond an "either" double bond, read as a real file's text: each crossed bond looks for another at both its atoms)
    const n = 3000;
    const count = { reads: 0 };
    const bonds: FBond[] = [];
    for (let i = 0; i < n - 1; i++) bonds.push(counted<FBond>({ a: i, b: i + 1, order: i % 2 ? 1 : 2, ...(i % 2 ? {} : { stereo: 'wavy' as const }) }, count));
    const atoms: FAtom[] = Array.from({ length: n }, (_, i) => ({ sym: 'C', x: i, y: (i % 2) * 0.8 }));
    const scene: FScene = { mols: [{ atoms, bonds }], arrows: [], pluses: [], texts: [], unit: 1 };
    const { doc } = sceneToDoc(scene, ACS_1996, null, { fromFile: true });
    // (the first and last double bonds have an end with no other bond, so are drawn plain)
    expect([...doc.bonds.values()].filter((b) => b.display === 'wavy')).toHaveLength(n / 2 - 2);
    // (a bound in the number of times the bonds' ends are read: a few for each bond, not one pass over all of them for each crossed one)
    expect(count.reads).toBeLessThan(60 * n);
  });

  it('puts the Abs flag on each of thousands of wedged structures, the atoms of each found in one pass', () => {
    // (each structure a pair of carbons joined by a wedge, under a chiral flag of 1: every structure gets a flag)
    const parts = 1500;
    const reads = { n: 0 };
    const atoms = new Proxy(Array.from({ length: 2 * parts }, (_, i) => ({ sym: 'C', x: Math.floor(i / 2) * 3 + (i % 2), y: 0 })) as FAtom[], {
      get(t, k, r) { if (typeof k === 'string' && /^\d+$/.test(k)) reads.n++; return Reflect.get(t, k, r); },
    });
    const bonds: FBond[] = Array.from({ length: parts }, (_, i) => ({ a: 2 * i, b: 2 * i + 1, order: 1, stereo: 'wedge' as const }));
    const mol: FMol = { atoms, bonds, chiral: true };
    const { doc } = sceneToDoc({ mols: [mol], arrows: [], pluses: [], texts: [], unit: 1 }, ACS_1996, null, { fromFile: true });
    expect(doc.shapes.size).toBe(parts);
    expect(reads.n).toBeLessThan(80 * parts);
  });

  it('opens a chain of tens of thousands of atoms with no chiral flag without running out of stack', () => {
    // (a 30,000-carbon chain: a structure finder that called itself once per atom would go 30,000 calls deep)
    const n = 30000;
    const scene = readScene('mol', v3000(Array.from({ length: n }, () => 'C')))!;
    expect(scene.mols[0].atoms).toHaveLength(n);
    const { doc } = sceneToDoc(scene, ACS_1996, null, { fromFile: true });
    expect(doc.atoms.size).toBe(n);
  });

  it('flags such a chain under a chiral flag of 1 without running out of stack either', () => {
    // (the same chain with one wedge at its start, under a chiral flag of 1: its one structure gets an Abs flag)
    const n = 30000;
    const atoms: FAtom[] = Array.from({ length: n }, (_, i) => ({ sym: 'C', x: i, y: (i % 2) * 0.8 }));
    const bonds: FBond[] = Array.from({ length: n - 1 }, (_, i) => ({ a: i, b: i + 1, order: 1, ...(i ? {} : { stereo: 'wedge' as const }) }));
    const { doc } = sceneToDoc({ mols: [{ atoms, bonds, chiral: true }], arrows: [], pluses: [], texts: [], unit: 1 }, ACS_1996, null, { fromFile: true });
    expect(doc.shapes.size).toBe(1);
  });

  it('looks at the AND and OR numbers drawn so far once, not again for each record of an SD file', () => {
    // (2000 records, each a pair of carbons whose first is in AND group 1 (MDLV30/STERAC1): every record's group needs a
    // number of its own; the atoms a map of drawn atoms hands out are counted, which a pass over the drawing for each
    // record makes grow with the square of the records)
    const records = 2000;
    const record = v3000(['C', 'C'], ['1'], ['M  V30 BEGIN COLLECTION', 'M  V30 MDLV30/STERAC1 ATOMS=(1 1)', 'M  V30 END COLLECTION']);
    const scene = readScene('sdf', Array.from({ length: records }, () => `${record}\n$$$$\n`).join(''))!;
    let looked = 0;
    const values = Map.prototype.values;
    vi.spyOn(Map.prototype, 'values').mockImplementation(function (this: Map<unknown, unknown>) {
      // (a map of drawn atoms: its values have an element number)
      for (const v of values.call(this)) { if (v && typeof v === 'object' && 'z' in v && 'x' in v) looked += this.size; break; }
      return values.call(this);
    });
    const { doc } = sceneToDoc(scene, ACS_1996, null, { fromFile: true });
    vi.mocked(Map.prototype.values).mockRestore();
    expect(new Set([...doc.atoms.values()].filter((a) => a.enhStereo).map((a) => a.enhStereo!.group)).size).toBe(records);
    expect(looked).toBeLessThan(20 * 2 * records);
  });

  it('puts the ring of each of hundreds of hapto cyclopentadienyl groups back, the bonds of each found without going through them all', () => {
    // (units of an η5 ring, written Kekulé as this program writes one, with its hydrogen-stated carbon, on an iron atom through a "*" point)
    const units = 250;
    const count = { reads: 0 };
    const atoms: FAtom[] = [];
    const bonds: FBond[] = [];
    for (let u = 0; u < units; u++) {
      const o = atoms.length;
      for (let k = 0; k < 5; k++) atoms.push({ sym: 'C', x: u * 5 + Math.cos(k * 1.2566), y: Math.sin(k * 1.2566), ...(k === 0 ? { hCount: 1 } : {}) });
      atoms.push({ sym: '*', x: u * 5, y: 0 }, { sym: 'Fe', x: u * 5, y: 2 });
      for (let k = 0; k < 5; k++) bonds.push(counted<FBond>({ a: o + k, b: o + (k + 1) % 5, order: k % 2 === 1 && k < 4 ? 2 : 1 }, count));
      bonds.push(counted<FBond>({ a: o + 6, b: o + 5, order: 1, endpts: [o, o + 1, o + 2, o + 3, o + 4], attach: 'all' }, count));
    }
    const scene: FScene = { mols: [{ atoms, bonds }], arrows: [], pluses: [], texts: [], unit: 1 };
    const { doc } = sceneToDoc(scene, ACS_1996, null, { fromFile: true });
    expect([...doc.bonds.values()].filter((b) => b.circle)).toHaveLength(5 * units);
    expect(count.reads).toBeLessThan(100 * bonds.length);
  });
});

describe('Crystal structures of more than 2000 atoms in the asymmetric unit', () => {
  // a grid of widely spaced carbon atoms (7.7 Å apart: no two bonded; a carbon-carbon bond is about 1.5 Å, CRC Handbook), in P 1
  const sparse = (count: number): Structure => {
    const side = Math.ceil(Math.cbrt(count));
    const atoms: Structure['atoms'] = Array.from({ length: count }, (_, i) => ({
      label: `C${i + 1}`, element: 'C', frac: [(i % side) / side, (Math.floor(i / side) % side) / side, Math.floor(i / (side * side)) / side],
      u: [[0.02, 0, 0], [0, 0.02, 0], [0, 0, 0.02]], anisotropic: false, occupancy: 1, part: '',
    }));
    return { name: 'grid', cell: [100, 100, 100, 90, 90, 90], symops: [[[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [0, 0, 0]]], atoms, orth: orthogonalisation(100, 100, 100, 90, 90, 90) };
  };

  it('is reported as cut short, not complete', () => {
    const g = grow(sparse(MAX_ATOMS + 1));
    expect(g.atoms).toHaveLength(MAX_ATOMS);
    expect(g.complete).toBe(false);
  });

  it('is complete when the asymmetric unit fits', () => {
    const g = grow(sparse(50));
    expect(g.atoms).toHaveLength(50);
    expect(g.complete).toBe(true);
  });

  // (the same grid as a CIF file's text, in P 1: the cell, its one symmetry operation and the atoms' fractional coordinates)
  const cif = (count: number) => {
    const side = Math.ceil(Math.cbrt(count));
    return ['data_grid', '_cell_length_a 100', '_cell_length_b 100', '_cell_length_c 100', '_cell_angle_alpha 90', '_cell_angle_beta 90', '_cell_angle_gamma 90',
      "_symmetry_space_group_name_H-M 'P 1'", 'loop_', '_symmetry_equiv_pos_as_xyz', 'x,y,z',
      'loop_', '_atom_site_label', '_atom_site_type_symbol', '_atom_site_fract_x', '_atom_site_fract_y', '_atom_site_fract_z',
      ...Array.from({ length: count }, (_, i) => `C${i + 1} C ${((i % side) / side).toFixed(4)} ${((Math.floor(i / side) % side) / side).toFixed(4)} ${(Math.floor(i / (side * side)) / side).toFixed(4)}`),
    ].join('\n') + '\n';
  };

  it('says the asymmetric unit has more atoms than are shown, in the window and in an SI crystal structure', async () => {
    const { readCif } = await import('../src/chem/cif');
    const block = readCif(cif(MAX_ATOMS + 5))[0];
    const { crystalFromBlock } = await import('../src/ui/crystal-dialog');
    const { xrayDrawing } = await import('../src/si/xray');
    const note = (await import(/* @vite-ignore */ '../src/' + 'design/xray') as { crystalPartialNote?: (c: object) => string | null }).crystalPartialNote;
    const spec = crystalFromBlock(block);
    // (labels off: laying out 2000 atom labels is slow, and the note does not depend on them)
    const si = xrayDrawing(block, { labels: false }, 500);
    expect('spec' in si && si.spec.partial).toBe(true);
    for (const c of [spec, 'spec' in si ? si.spec : {}]) {
      expect(note?.(c)).toBe(`The asymmetric unit has ${MAX_ATOMS + 5} atoms; only the first ${MAX_ATOMS} are shown.`);
    }
 }, 20000);
});

describe('Expanding a label whose atoms have hydrogens its text does not write', () => {
  // A nitrogen with four bonds and a charge of +1 is an ammonium nitrogen, and carries a hydrogen when it has three other
  // groups' bonds only (IUPAC Blue Book 2013, P-73.1.1.2, onium ions); silicon is tetravalent (IUPAC Gold Book, "valence").
  it('gives an ammonium nitrogen bonded three times its hydrogen', () => {
    const smiles = labelSmiles({ label: 'CH2NMe2+' } as never, 1)!;
    expect(smiles).toContain('[NH+]');
    expect(smiles).not.toContain('[N+]');
  });

  it('gives a silicon bonded three times its hydrogen, and a silicon bonded four times none', () => {
    expect(labelSmiles({ label: 'CH2SiMe2' } as never, 1)).toContain('[SiH]');
    expect(labelSmiles({ label: 'CH2SiMe3' } as never, 1)).toContain('[Si](C)(C)C');
  });

  it('keeps the first atom of the label as it is, where it joins the drawing', () => {
    expect(labelSmiles({ label: 'SiMe3' } as never, 1)).toBe('[Si](C)(C)C');
  });

  it('gives no hydrogens the text does not imply: a charged carbon, a chain\'s last atom, a heavy atom, an atom bonded to a metal', () => {
    // (OpenSMILES specification, bracket atoms: a bracket atom has exactly the hydrogens written in it, so each of
    // these keeps the count its label writes, none: C+ is a carbocation as written, and tin and lithium's bonds are
    // not counted by the organic valence rule)
    for (const [label, not] of [['CH2C+', '[CH2+]'], ['CH2N+', '[NH3+]'], ['CH2N2+', '[NH3+]'], ['CH2Sn', '[SnH'], ['CH2SnMe2', '[SnH'], ['LiSiMe3', '[SiH']]) {
      const smiles = labelSmiles({ label } as never, 1) ?? '';
      expect(smiles, label).not.toContain(not);
    }
  });
});

describe('The repeat label of a bracket pair drawn from the bottom up', () => {
  const pair = (which: 0 | 1) => ({ ...bracketsAround({ x1: 0, y1: 0, x2: 40, y2: 30 }, 'square')[which], id: 1, pair: true, repeat: 'n' });
  /** The lower end of a pair's other (closing) half: its spine moved 0.6 of its length along the lips, as the pair is drawn. */
  const closingEnd = (s: { x1: number; y1: number; x2: number; y2: number }) => {
    const l = Math.hypot(s.x2 - s.x1, s.y2 - s.y1), lip = { x: -(s.y2 - s.y1) / l, y: (s.x2 - s.x1) / l };
    const ends = [{ x: s.x1 + lip.x * l * 0.6, y: s.y1 + lip.y * l * 0.6 }, { x: s.x2 + lip.x * l * 0.6, y: s.y2 + lip.y * l * 0.6 }];
    return ends[0].y >= ends[1].y ? ends[0] : ends[1];
  };

  it('goes by the closing half, on the right, not by the opening half', () => {
    // the left bracket of bracketsAround runs from the bottom up, its lips pointing right; the other half is drawn 0.6 of its length (18) to the right of it
    const s = pair(0);
    const at = repeatLabelPlace(s, 8, 5);
    const end = closingEnd(s);
    // (just outside the closing half's lower end, within a label's height of it)
    expect(at.x).toBeGreaterThanOrEqual(end.x);
    expect(Math.hypot(at.x - end.x, at.y - end.y)).toBeLessThan(8);
  });

  it('is still outside the bracket when the pair is drawn from the top down', () => {
    const at = repeatLabelPlace(pair(1), 8, 5);
    expect(at.x).toBeGreaterThan(40);
  });

  it('goes by the closing half of a slanted pair too, in a saved ChemDraw file', async () => {
    // (a pair whose spine rises from (0, 10) to (40, 0), its lips pointing down and a little to the right)
    const { writeCdxml } = await import('../src/io/cdxml-write');
    const shape = { kind: 'bracket' as const, bracket: 'square' as const, pair: true, repeat: 'n', x1: 0, y1: 10, x2: 40, y2: 0 };
    const d = new Doc();
    d.edit('bracket', () => { d.addShape(shape as never); });
    const text = writeCdxml(d, { name: 'slant.cdxml', textMeasure: (t, size) => t.length * size * 0.5 });
    const p = /Name="bracketusage"><t p="([-\d.]+) ([-\d.]+)"/.exec(text);
    expect(p).not.toBeNull();
    const end = closingEnd(shape);
    expect(Math.hypot(Number(p![1]) - end.x, Number(p![2]) - end.y)).toBeLessThan(8);
  });
});

describe('Group radicals: what is checked once and what is left alone', () => {
  // Cyanide's two atoms joined by a triple bond (CN-; PubChem CID 5975): a group drawn with a single bond is not that label
  const cn = (order: number, bonds = true, mass = '') => readMolfile([
    '', '  made for a test', '', '  0  0  0     0  0            999 V3000',
    'M  V30 BEGIN CTAB', `M  V30 COUNTS 2 ${bonds ? 1 : 0} 1 0 0`,
    'M  V30 BEGIN ATOM', `M  V30 1 C 0 0 0 0${mass}`, 'M  V30 2 N 1 0 0 0', 'M  V30 END ATOM',
    ...(bonds ? ['M  V30 BEGIN BOND', `M  V30 1 ${order} 1 2`, 'M  V30 END BOND'] : []),
    'M  V30 BEGIN SGROUP', 'M  V30 1 SUP 0 ATOMS=(2 1 2) LABEL=CN', 'M  V30 END SGROUP',
    'M  V30 END CTAB', 'M  END',
  ].join('\n'))?.atoms;

  it('calculates the group\'s Kekulé structures once, whichever pass of hydrogens looks at it', () => {
    const forms = vi.spyOn(labelsModule, 'kekuleForms');
    expect(cn(1)?.map((a) => a.sym)).toEqual(['C', 'N']);
    expect(forms).toHaveBeenCalledTimes(1);
  });

  it('keeps the group drawn out, before any Kekulé structures, when its bond count differs from the label\'s', () => {
    const forms = vi.spyOn(labelsModule, 'kekuleForms');
    expect(cn(3, false)?.map((a) => a.sym)).toEqual(['C', 'N']);
    expect(forms).not.toHaveBeenCalled();
  });

  it('keeps a group drawn out when only a mass number marks it', () => {
    // a carbon-13 (mass number 13, IUPAC) in a "CN" group: the label CN says no mass number
    expect(cn(3, true, ' MASS=13')?.map((a) => a.sym)).toEqual(['C', 'N']);
    expect(cn(3, true, ' MASS=13')?.[0].iso).toBe(13);
  });

  it('contracts the group of the right bond order to its label', () => {
    expect(cn(3)?.map((a) => a.sym)).toEqual(['CN']);
  });
});

describe('V2000 coordinates too wide for their columns', () => {
  it('writes the molfile as V3000, with every coordinate whole', () => {
    // (V2000 gives each coordinate ten columns, four decimals: 99999.9999 at most; BIOVIA CTfile Formats, 2020)
    const d = new Doc();
    const L = d.style.bondLength;
    d.edit('far', () => { const a = d.addAtom(0, 0, 6), b = d.addAtom(L * 150_000, 0, 8); d.addBond(a.id, b.id, 1); });
    const out = toMolfile(d, d.atoms.keys(), '', { files: true });
    expect(out.molblock).toContain('V3000');
    expect(out.v3000Because).toMatch(/coordinates/);
    const back = readMolfile(out.molblock)!;
    expect(Math.abs(back.atoms[1].x - back.atoms[0].x)).toBeCloseTo(150_000, 1);
  });

  it('stays V2000 when they fit', () => {
    const d = new Doc();
    d.edit('near', () => { const a = d.addAtom(0, 0, 6), b = d.addAtom(d.style.bondLength * 90_000, 0, 8); d.addBond(a.id, b.id, 1); });
    expect(toMolfile(d, d.atoms.keys(), '', { files: true }).molblock).toContain('V2000');
  });

  it('never writes a coordinate that is not a number', () => {
    // (no molfile reader takes NaN or Infinity in a coordinate field: BIOVIA CTfile Formats, 2020, gives numbers only)
    const d = new Doc();
    d.edit('odd', () => { const a = d.addAtom(0, 0, 6), b = d.addAtom(Number.NaN, Number.POSITIVE_INFINITY, 8); d.addBond(a.id, b.id, 1); });
    const out = toMolfile(d, d.atoms.keys(), '', { files: true }).molblock;
    expect(out).not.toMatch(/NaN|Infinity/);
  });

  it('writes as V3000 when an added hydrogen or a computed geometry is too far out, as the drawing\'s molfile does', async () => {
    const { readCtab } = await import('../src/chem/stereo');
    // (a methane carbon at x = 99999 Å, fitting V2000's ten columns, given a hydrogen 1.09 Å further out, which does not)
    const mol = ['', '  made for a test', '', '  1  0  0  0  0  0  0  0  0  0999 V2000', ' 99999.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0', 'M  END'].join('\n');
    const written = readCtab(mol)!.write(new Map(), [{ x: 100000.09, y: 0, sym: 'H', to: 0 }]);
    expect(written).toContain('V3000');
    expect(readMolfile(written)!.atoms.map((a) => Math.round(a.x))).toEqual([99999, 100000]);
    const { skeletonMolfile } = await import('../src/chem/qm-bonds');
    const far = skeletonMolfile([{ el: 'C', x: 0, y: 0, z: 0 }, { el: 'C', x: 150000, y: 0, z: Number.NaN }], []).molblock;
    expect(far).toContain('V3000');
    expect(far).not.toMatch(/NaN/);
  });
});

describe('Compound Library: importing an SD file with nothing new', () => {
  const MOL = 'x\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\nM  END\n';
  const SD = `${MOL}> <ID>\n1\n\n$$$$\n`;
  // methane, CH4 (PubChem CID 297), as the library keeps it
  const window_ = async () => {
    let data: LibraryData = addStructures(emptyLibrary(), [{ molfile: MOL, smiles: 'C', formula: 'CH4', mw: 16.04, label: '1' } as StructureIn], '', 1).lib;
    let changes = 0;
    const lib = { load: async () => {}, get now() { return data; }, onChange: () => () => {}, change: (f: (l: LibraryData) => LibraryData) => { const next = f(data); if (next !== data) changes++; data = next; }, problem: '' } as unknown as Library;
    const host = {
      flash: vi.fn(), selected: vi.fn(), numbered: vi.fn(), fromText: vi.fn(), insert: vi.fn(() => ''), insertsInto: () => 'the drawing',
      picture: vi.fn(() => null), contains: vi.fn(), openFile: vi.fn(), saveSdf: vi.fn(), fileName: () => '', location: vi.fn(async () => {}),
      pickSdf: vi.fn(async () => ({ name: 'again.sdf', text: SD })),
      fromMolfiles: vi.fn(async (m: string[]) => m.map(() => ({ molfile: MOL, smiles: 'C', formula: 'CH4', mw: 16.04 }))),
    } as unknown as CompoundLibraryHost;
    await new CompoundLibraryWindow(lib, host).open([]);
    const click = (name: string) => [...[...document.querySelectorAll('dialog.compound-library')].at(-1)!.querySelectorAll('button')].find((x) => x.textContent === name)!.click();
    return { click, changes: () => changes, host };
  };

  it('leaves the library as it was: nothing saved, nothing marked modified', async () => {
    const w = await window_();
    w.click('Import SD File…');
    await until(() => (w.host.fromMolfiles as ReturnType<typeof vi.fn>).mock.calls.length > 0);
    await tick(50);
    expect(w.changes()).toBe(0);
  });
});

describe('Crystal Structure window', () => {
  // a made-up CIF of three carbon atoms in P 1, two bonded pairs (C1-C2 and C2-C3, each about 1.54 Å: the C-C bond of ethane, 1.54 Å, CRC Handbook)
  const CIF = `data_pair
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
_symmetry_space_group_name_H-M 'P 1'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0.100 0.100 0.100
C2 C 0.254 0.100 0.100
C3 C 0.331 0.233 0.100
`;
  const open = (editing: Parameters<typeof askCrystal>[0] = null) => {
    const result = askCrystal(editing, 14.4, { pickFile: async () => null, copy: async () => {}, ...(editing ? {} : { file: { name: 'pair.cif', text: CIF } }) });
    const form = document.querySelector<HTMLFormElement>('dialog.crystal-dialog form')!;
    return { result, form, canvas: form.querySelector('canvas')! };
  };
  const mouse = (target: Element, type: string, x: number, y: number) => target.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }), { pointerId: 1 }));

  it('holds the labels where they were while the structure is turned, in the fitting of the zoom too', () => {
    const { form, canvas } = open();
    // labels on, placed afresh each time (auto): the setting that makes dragging slow
    form.querySelector<HTMLInputElement>('input[name=labels]')!.checked = true;
    const place = form.querySelector<HTMLSelectElement>('select[name=labelPlace]')!;
    place.value = 'auto';
    form.dispatchEvent(new Event('change', { bubbles: true }));
    vi.mocked(fittingZoom).mockClear();
    mouse(canvas, 'pointerdown', 100, 100);
    mouse(canvas, 'pointermove', 110, 104);
    const during = vi.mocked(fittingZoom).mock.calls;
    expect(during.length).toBeGreaterThan(0);
    // every call while holding is given the held offsets of all three labels
    for (const [, view] of during) expect(Object.keys(view.labelOffsets ?? {}).sort()).toEqual(['C1', 'C2', 'C3']);
    mouse(canvas, 'pointerup', 110, 104);
  });

  it('keeps a stick, fill or wire view as it is when Redraw is pressed', async () => {
    const first = open();
    first.form.dispatchEvent(new Event('submit', { cancelable: true }));
    const plate = (await first.result)!;
    for (const d of document.querySelectorAll('dialog')) d.remove();
    plate.crystal!.view.style = 'stick';
    const again = open(plate);
    again.form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect((await again.result)!.crystal!.view.style).toBe('stick');
  });
});

describe('Enhanced stereo groups of several structures in one file', () => {
  // two records of an SD file, each a pair of carbons whose first is in an AND group numbered 1 (BIOVIA CTfile
  // Formats, 2020, V3000 collections: MDLV30/STERAC1); centers with one number are one group whatever structure they are in,
  // so the second structure's group takes a number of its own when the file is drawn
  const record = v3000(['C', 'C'], ['1'], ['M  V30 BEGIN COLLECTION', 'M  V30 MDLV30/STERAC1 ATOMS=(1 1)', 'M  V30 END COLLECTION']);
  const sdf = `${record}\n$$$$\n${record}\n$$$$\n`;

  it('numbers each structure\'s AND group apart when the file is opened', () => {
    const scene = readScene('sdf', sdf)!;
    expect(scene.mols).toHaveLength(2);
    const { doc } = sceneToDoc(scene, ACS_1996, null, { fromFile: true });
    const groups = [...doc.atoms.values()].filter((a) => a.enhStereo).map((a) => a.enhStereo!.group);
    expect(groups).toHaveLength(2);
    expect(new Set(groups).size).toBe(2);
  });

  it.each(['ket', 'mrv', 'cml'] as const)('keeps two structures of one AND group as one group in a %s file, whose numbers are the whole file\'s', (format) => {
    // (a drawing whose two structures' centers are both in AND group 1, one mixture: KET, Marvin and CML number their
    // groups for the whole file, as this program writes them, so both come back as &1)
    const doc = new Doc();
    doc.bulk(() => { addMolfile(doc, record, 0, 0, { keepGroups: true }); addMolfile(doc, record, 200, 0, { keepGroups: true }); });
    const text = (format === 'ket' ? writeKetFile : format === 'mrv' ? writeMrvFile : writeCmlFile)(doc).text;
    const scene = readScene(format, text)!;
    expect(scene.mols).toHaveLength(2);
    const back = sceneToDoc(scene, ACS_1996, null, { fromFile: true }).doc;
    expect([...back.atoms.values()].filter((a) => a.enhStereo).map((a) => `${a.enhStereo!.type}${a.enhStereo!.group}`)).toEqual(['and1', 'and1']);
  });

  it('numbers them apart in a pasted molfile too, as before', () => {
    const doc = new Doc();
    doc.bulk(() => { addMolfile(doc, record, 0, 0); addMolfile(doc, record, 100, 0); });
    expect(new Set([...doc.atoms.values()].filter((a) => a.enhStereo).map((a) => a.enhStereo!.group)).size).toBe(2);
  });
});

describe('A V2000 atom line\'s mass difference', () => {
  // The mass difference column is the "difference from mass in periodic table" (BIOVIA CTfile Formats, 2020, V2000 atom
  // block), read as RDKit and CDK read it: from the mass number of the element's most abundant isotope. Most abundant
  // isotopes (IUPAC CIAAW, Isotopic Compositions of the Elements 2021): 1H, 12C, 35Cl, 79Br (50.69 %), 63Cu (69.15 %),
  // 120Sn (32.58 %), 80Se (49.61 %). So 1 on H is deuterium (2), 1 on C is carbon-13, 2 on Cl is chlorine-37, 2 on Br
  // is bromine-81, 2 on Cu is copper-65, -2 on Sn is tin-118 and -2 on Se is selenium-78.
  const line = (sym: string, dd: number) => `${(0).toFixed(4).padStart(10)}${(0).toFixed(4).padStart(10)}${(0).toFixed(4).padStart(10)} ${sym.padEnd(3)}${String(dd).padStart(2)}  0  0  0  0  0  0  0  0  0  0`;
  const mol = (atoms: string[], more: string[] = []) => ['', '  made for a test', '', `${String(atoms.length).padStart(3)}  0  0  0  0  0  0  0  0  0999 V2000`, ...atoms, ...more, 'M  END'].join('\n');

  it.each([['H', 1, 2], ['C', 1, 13], ['Cl', 2, 37], ['C', -1, 11], ['Br', 2, 81], ['Cu', 2, 65], ['Sn', -2, 118], ['Se', -2, 78]])('reads %s with a difference of %i as mass number %i', (sym, dd, mass) => {
    expect(readMolfile(mol([line(sym, dd)]))!.atoms[0].iso).toBe(mass);
  });

  it('leaves an atom with no difference alone, and lets an M  ISO line decide', () => {
    expect(readMolfile(mol([line('C', 0)]))!.atoms[0].iso).toBeUndefined();
    expect(readMolfile(mol([line('C', 1)], ['M  ISO  1   1  14']))!.atoms[0].iso).toBe(14);
  });

  it('drops every atom\'s difference once the molfile has an M  ISO line, as M  CHG lines drop the charge column', () => {
    // (CTfile Formats: the M  ISO line takes precedence over the atom block's mass difference)
    const m = readMolfile(mol([line('C', 1), line('C', 0)], ['M  ISO  1   2  14']))!;
    expect(m.atoms.map((a) => a.iso)).toEqual([undefined, 14]);
  });

  it('is read the same when a label is drawn out from a molfile', async () => {
    // (a label's molfile from the chemistry engine: the "*" it hangs from, then a carbon with a difference of 1, carbon-13)
    const { expandWithMolblock } = await import('../src/chem/expand');
    const block = (more: string[]) => ['', '  made for a test', '', '  2  1  0  0  0  0  0  0  0  0999 V2000', line('*', 0), line('C', 1).replace(/^( +)0\.0000/, (_m, sp: string) => `${sp}1.5000`), '  1  2  1  0', ...more, 'M  END'].join('\n');
    for (const [more, mass] of [[[], 13], [['M  ISO  1   2  12'], 12]] as const) {
      const doc = new Doc();
      let label = 0;
      doc.bulk(() => {
        const a = doc.addAtom(0, 0, 6).id;
        label = doc.addAtom(30, 0, 6, { label: 'Me' }).id;
        doc.addBond(a, label, 1);
        expandWithMolblock(doc, label, block([...more]));
      });
      expect([...doc.atoms.values()].map((a) => a.isotope).filter(Boolean)).toEqual([mass]);
    }
  });
});

describe('Chem4Word CML with single quotes on its namespace', () => {
  const cml = (open: string, before = '') => `<?xml version="1.0"?>${before}<cml:cml ${open}><cml:molecule id="m1"><cml:atomArray>
    <cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="C" x2="1.5" y2="0"/></cml:atomArray>
    <cml:bondArray><cml:bond atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule></cml:cml>`;
  const double = `xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"`;
  const single = `xmlns:cml='http://www.xml-cml.org/schema' xmlns:c4w='http://www.chem4word.com/cml'`;

  it('reads its y axis downward, as with double quotes', () => {
    expect(readCmlFile(cml(double))?.yDown).toBe(true);
    expect(readCmlFile(cml(single))?.yDown).toBe(true);
  });

  it('finds it after a long comment too, and not in plain CML', () => {
    expect(readCmlFile(cml(single, `<!-- ${'x'.repeat(5000)} -->`))?.yDown).toBe(true);
    expect(readCmlFile(cml(`xmlns:cml='http://www.xml-cml.org/schema'`))?.yDown).toBeUndefined();
  });

  it('is found from the parsed file: not in a comment, on a molecule far down, or as the default namespace', () => {
    // (a comment naming the namespace in plain CML declares nothing)
    expect(readCmlFile(cml(`xmlns:cml='http://www.xml-cml.org/schema'`, '<!-- xmlns:c4w="http://www.chem4word.com/cml" -->'))?.yDown).toBeUndefined();
    // (declared on the molecule, after 5000 characters of another molecule's name)
    const late = `<?xml version="1.0"?><cml:cml xmlns:cml="http://www.xml-cml.org/schema"><cml:molecule id="m0"><cml:name>${'x'.repeat(5000)}</cml:name></cml:molecule>`
      + `<cml:molecule id="m1" xmlns:c4w='http://www.chem4word.com/cml'><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="C" x2="1.5" y2="0"/></cml:atomArray>`
      + '<cml:bondArray><cml:bond atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule></cml:cml>';
    expect(readCmlFile(late)?.yDown).toBe(true);
    // (the Chem4Word namespace as the default one, its elements unprefixed)
    const plain = `<?xml version="1.0"?><cml xmlns="http://www.chem4word.com/cml"><molecule id="m1"><atomArray><atom id="a1" elementType="C" x2="0" y2="0"/>`
      + '<atom id="a2" elementType="C" x2="1.5" y2="0"/></atomArray><bondArray><bond atomRefs2="a1 a2" order="S"/></bondArray></molecule></cml>';
    expect(readCmlFile(plain)?.yDown).toBe(true);
  });
});

describe('The list of what a ChemDraw file has that is not shown yet', () => {
  const read = (body: string) => readCdxml(`<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="1"><page id="1">${body}</page></CDXML>`);

  it('says a graphic with no type as a graphic, not "graphic null"', () => {
    const { stats } = read('<graphic id="3" BoundingBox="0 0 10 10"/>');
    expect(Object.keys(stats.skipped).join()).not.toContain('null');
    expect(skippedText(stats.skipped)).toBe('1 graphic');
  });

  it('puts a variable attachment moved to the middle of its atoms in the notes, since it is shown', () => {
    const ring = [10, 11, 12, 13, 14, 15].map((id, k) => `<n id="${id}" p="${(100 + 20 * Math.cos(k * Math.PI / 3)).toFixed(2)} ${(100 + 20 * Math.sin(k * Math.PI / 3)).toFixed(2)}"/>`).join('');
    const { stats } = read(`<fragment id="2">${ring}<n id="40" p="120 120" NodeType="VariableAttachment" Attachments="10 11 12"/></fragment>`);
    expect(stats.skipped).toEqual({});
    expect(stats.notes?.join(' ')).toMatch(/variable attachment is shown at the middle of its atoms/);
    expect(skippedText(stats.skipped)).toBe('');
  });

  it('writes plurals and plain names', () => {
    expect(skippedText({ 'LinkNode node': 1 })).toBe('1 link node');
    expect(skippedText({ 'LinkNode node': 3, tlcplate: 2, spectrum: 2 })).toBe('3 link nodes, 2 TLC plates, 2 spectra');
    expect(skippedText({ 'ring fill': 2, 'table cell': 1, 'arrow without ends': 1 })).toBe('2 ring fills, 1 table cell, 1 arrow without ends');
    expect(skippedText({ 'graphic Orbital': 2 })).toBe('2 orbital graphics');
  });

  it('keeps a readable name for the ChemDraw objects it knows, and counts only ones it has never heard of together', () => {
    expect(skippedText({ bioshape: 2, chemicalproperty: 1, tlclane: 1 })).toBe('2 biological shapes, 1 chemical property, 1 TLC lane');
  });

  it('says the reading\'s notes when a ChemDraw file\'s text is opened for the speed tests too', async () => {
    // (openText in main.ts, run with what it uses passed in: a reading with one note and nothing left out)
    const flashes: string[] = [];
    const stats = { atoms: 2, bonds: 1, captions: 0, arrows: 0, shapes: 0, skipped: {}, parseMs: 0, buildMs: 0, notes: ['A variable attachment is shown at the middle of its atoms.'] };
    const openText = await mainFunction<(t: string, n: string) => unknown>('openText', {
      performance, readCdxml: () => ({ doc: {}, stats }), doc: { loadFrom: () => {} }, editor: { clearSelection: () => {}, fit: () => {}, frame: () => {} },
      renderer: { lastSceneMs: 0 }, skippedText, drawingCounts, flash: (m: string) => flashes.push(m), updatePanels: () => {}, window: {}, lastStats: null, lastOpen: '',
    });
    openText('', 'test.cdxml');
    expect(flashes.join(' ')).toContain('A variable attachment is shown at the middle of its atoms.');
  });

  it('says no raw element name, and counts objects it has no word for together', () => {
    expect(skippedText({ weirdthing: 1, otherweird: 2 })).toBe('3 other ChemDraw objects');
    expect(skippedText({ 'weirdthing in a table cell': 1 })).toBe('1 other ChemDraw object in a table cell');
    expect(skippedText({ geometry: 2 })).toBe('2 geometric constraints');
  });
});

describe('The failure message of Copy as SVG', () => {
  const refuse = () => {
    (globalThis as { ClipboardItem?: unknown }).ClipboardItem = class { constructor(public items: unknown) {} };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: () => Promise.reject(new Error('no')), writeText: () => Promise.reject(new Error('no')) } });
  };

  it('names Export Picture, the command a drawing has, not Save as Picture', async () => {
    refuse();
    const msg = await copySvg('<svg xmlns="http://www.w3.org/2000/svg"/>');
    expect(msg).toContain('Use Export Picture instead.');
    expect(msg).not.toContain('Save as Picture');
  });

  it('names Save as Picture for a chart in a sheet, and nothing where the tab has no such command', async () => {
    refuse();
    expect(await copySvg('<svg xmlns="http://www.w3.org/2000/svg"/>', 'Save as Picture')).toContain('Use Save as Picture instead.');
    expect(await copySvg('<svg xmlns="http://www.w3.org/2000/svg"/>', null)).toBe('This browser would not take the SVG.');
  });

  it('names the command it is given when Copy as Picture is refused too, and nothing for none', async () => {
    refuse();
    const { copyPictureItems } = await import('../src/io/clipboard');
    const pic = (cmd: string | null) => (copyPictureItems as (...a: unknown[]) => Promise<string>)([], { x1: 0, y1: 0, x2: 10, y2: 10 }, document.createElement('canvas'), 96, cmd);
    expect(await pic('Save as Picture')).toBe('This browser would not take the picture. Use Save as Picture instead.');
    expect(await pic(null)).toBe('This browser would not take the picture.');
  });

  it('names Save as Picture…, the SI crystal structure\'s own button, from its Copy As SVG and Copy As Picture', async () => {
    // (the SI Crystal Structure tab's button that saves the picture, in the SI ribbon, and the names its copy commands pass)
    const fs = await import('node:fs');
    const html = fs.readFileSync('src/ui/si-mode.ts', 'utf8');
    const button = /data-si-xray="save-picture"[^>]*>([^<]+)</.exec(html)?.[1].replace('…', '').trim();
    expect(button).toBe('Save as Picture');
    const page = fs.readFileSync('src/ui/si-xray.ts', 'utf8');
    expect(page).toContain(`copySvg(svg, '${button}')`);
    expect(page).toContain(`canvas, 300, '${button}')`);
  });
});
