// @vitest-environment jsdom
// App-shell fixes from an outside review (read, not run): each was checked against the code
// first. main.ts runs the whole app when imported, so its functions are taken from its source and
// run with what they use from the rest of the app passed in (the pattern of
// triage-app-shell.test.ts); the pure pieces are tested as they are. Each test fails on the code
// the review found.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { Doc, type Caption } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { descriptorSig, stereoSig, structureSig } from '../src/editor/attached';
import { groupedIons, placeSpecies } from '../src/chem/species';
import { textRuns } from '../src/chem/arrow-text';
import { extractDrawing } from '../src/io/clipboard';
import { plainMeasure, setRoleLimits } from '../src/chem/reaction';
import { StepCache } from '../src/chem/step-cache';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { emptyLibrary, libraryText, parseLibrary } from '../src/library/library';
import { parseIdStart } from '../src/chem/compound-numbers';
import { isRxn, parseRxn, reactionSmiles, rxnBlock, splitReactionSmiles } from '../src/chem/reaction-io';
import { addMolfile, readMolfile } from '../src/io/chem-formats';
import { atomsBox } from '../src/editor/arrange';
import { chartTab, type ChartChoice } from '../src/ui/newman-chart-tab';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');

/** The text of a top-level function of main.ts (from `start`) to its closing brace. */
function body(start: string): string {
  const at = main.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
}
/** A function of main.ts made runnable, with what it uses from the rest of the app passed in. */
function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const L = 14.4;

/** Ethanol, CH3CH2OH, drawn as its three heavy atoms. */
function ethanol(): { doc: Doc; o: number; frag: Set<number> } {
  const doc = new Doc();
  const o = doc.edit('ethanol', () => {
    const c1 = doc.addAtom(0, 0, 6), c2 = doc.addAtom(L, -L / 2, 6), o = doc.addAtom(2 * L, 0, 8);
    doc.addBond(c1.id, c2.id, 1);
    doc.addBond(c2.id, o.id, 1);
    return o.id;
  });
  return { doc, o, frag: doc.fragmentOf(o) };
}

describe('Structure to Name gives no name to a structure edited while it was named', () => {
  const src = body('async function structureToName(');
  const run = (edit: boolean) => {
    const { doc, o, frag } = ethanol();
    const flashes: string[] = [];
    const structureToName = runnable<() => Promise<void>>(src, 'structureToName', {
      chosenStructures: () => [frag], WHY: { name: 'Select a structure.' }, flash: (m: string) => flashes.push(m),
      chem: { ready: true, molToSmiles: async () => 'CCO' }, toMolfile, sameDrawing: () => ({ left: () => false }),
      namer: { ready: true }, scheduleAnalysis: () => {}, structureSig, stereoSig, doc,
      // the oxygen made a nitrogen while the namer runs (the atom ids stay the same)
      nameOf: async () => { if (edit) doc.edit('N', () => doc.updateAtom(o, { z: 7 })); return { kind: 'found', name: 'ethanol' }; },
      editor: { measure: () => plainMeasure(doc), changed: () => {} },
      lookCaption: () => ({ x: 0, y: 0, runs: textRuns('ethanol'), justify: 'left' }), nameRuns: () => [], placeAttached: () => {},
    });
    return { doc, flashes, go: structureToName };
  };
  it('names the structure that was read', async () => {
    const r = run(false);
    await r.go();
    expect(r.doc.captions.size).toBe(1);
  });
  it('an element changed while the namer runs: no name is added', async () => {
    const r = run(true);
    await r.go();
    expect(r.doc.captions.size).toBe(0);
    expect(r.flashes.join(' ')).toMatch(/changed while it was being named/);
  });
});

describe('a torsion scan is kept under the energy method it was asked with', () => {
  it('switching from xTB to MMFF during a scan leaves the first scan asked for xTB', async () => {
    const page = document.createElement('div');
    document.body.append(page);
    const asked: ChartChoice[] = [];
    let finish: (v: unknown) => void = () => {};
    chartTab(page, {
      pairs: async () => [{ label: 'CH3 (front) and CH3 (back)', a: 0, d: 3 }],
      scan: (_rev, c) => { asked.push(c); return new Promise((r) => { finish = r; }); },
      paint: () => {}, copy: () => {},
    }, { step: 10, insets: 'all', names: 'textbook', unit: 'kcal/mol', barriers: true, sawhorse: true, method: 'xtb', layout: 'rows' }, () => false, true, () => {}).open();
    await tick(); await tick();
    expect(asked).toHaveLength(1);
    const method = page.querySelector<HTMLSelectElement>('select[name=cmethod]')!;
    method.value = 'mmff';
    method.dispatchEvent(new Event('change'));
    await tick(); await tick();
    finish({});
    expect(asked).toHaveLength(2);
    expect(asked[0].method).toBe('xtb');
    expect(asked[1].method).toBe('mmff');
  });
  it('the scan itself reads the choice once, before its key and its awaits', () => {
    const s = main.slice(main.indexOf('    scan(rev: boolean,'), main.indexOf('    /** Each end named by its group'));
    expect(s.indexOf('const c = { ...asked };')).toBeGreaterThan(-1);
    expect(s.indexOf('const c = { ...asked };')).toBeLessThan(s.indexOf('const key ='));
  });
});

describe('changing the role reach works the reaction roles out again', () => {
  it('a cached step is not used once Settings ▸ Schemes changes the reach', () => {
    const doc = new Doc();
    doc.edit('scheme', () => {
      doc.addAtom(100, 0);
      doc.addAtom(260, 0);
      doc.addArrow({ tail: { x: 140, y: 0 }, head: { x: 220, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
    });
    const cache = new StepCache();
    try {
      cache.get(doc, () => plainMeasure(doc));
      expect(cache.fresh(doc)).toBe(true);
      setRoleLimits({ reach: 6, lane: 2 });
      expect(cache.fresh(doc)).toBe(false);
      cache.get(doc, () => plainMeasure(doc));
      expect(cache.computed).toBe(2);
      expect(cache.fresh(doc)).toBe(true);
    } finally {
      setRoleLimits({});
    }
  });
});

describe('a recovery note that could not be written is tried again', () => {
  const src = body('async function noteSiSource(');
  const make = (fails: boolean) => runnable<(p: unknown, st: { notedDirty: boolean }, unsaved: boolean) => Promise<boolean>>(src, 'noteSiSource', {
    siFiles: async () => ({ note: async () => { if (fails) throw new Error('The disk is full'); } }),
  });
  const st = () => ({ notedDirty: true, working: { root: 'work' }, stamp: null });
  const p = { file: 'Example.chemsi', title: 'Example' };
  it('a failed note of unsaved changes leaves it to be noted again at the next change', async () => {
    const s = st();
    await make(true)(p, s, true);
    expect(s.notedDirty).toBe(false);
  });
  it('a note written stays noted', async () => {
    const s = st();
    expect(await make(false)(p, s, true)).toBe(true);
    expect(s.notedDirty).toBe(true);
  });
});

describe('the compound library keeps a counterion typed as text and grouped with its structure', () => {
  it('BF4− grouped with a tetramethylammonium goes into the molfile and the drawing', async () => {
    // tetramethylammonium tetrafluoroborate, [N(CH3)4]+ BF4−: tetrafluoroborate is one boron and
    // four fluorines (IUPAC, Nomenclature of Inorganic Chemistry, 2005, IR-8)
    const d = new Doc();
    const n = d.edit('n', () => d.addAtom(0, 0, 7, { charge: 1, label: 'NMe4' }));
    const bf4 = d.edit('t', () => d.addCaption({ x: 30, y: 0, runs: textRuns('BF4−'), justify: 'left' }));
    d.edit('g', () => { d.updateAtom(n.id, { grp: 1 }); d.updateCaption(bf4.id, { grp: 1 }); });
    const structuresFor = runnable<(d: Doc, parts: { atoms: number[] }[]) => Promise<{ molfile: string; drawing: { captions: Caption[] } }[]>>(body('async function structuresFor('), 'structuresFor', {
      toMolfile, groupedIons, placeSpecies, extractDrawing,
      weighMolfiles: async (mbs: string[]) => mbs.map(() => ({ smiles: 'x', formula: 'x', mw: 1 })),
    });
    const [got] = await structuresFor(d, [{ atoms: [n.id] }]);
    const mol = readMolfile(got.molfile)!;
    expect(mol.atoms.filter((a) => a.sym === 'B')).toHaveLength(1);
    expect(mol.atoms.filter((a) => a.sym === 'F')).toHaveLength(4);
    expect(got.drawing.captions).toHaveLength(1);
  });
});

describe('a linked manuscript compiles the SI with its PDF pages', () => {
  it('the linked compile places spectrum PDFs as Compile to Document does', () => {
    const b = body('async function compileForLink(');
    expect(b).toContain('pdfPages:');
    expect(b).toContain('contentBox:');
  });
});

describe('a linked SI project read again notices a changed ID table', () => {
  it('two reads that differ only in a section\'s ID table have different signatures', async () => {
    const make = () => runnable<(p: unknown) => Promise<string>>(body('function siSignature('), 'siSignature', { siSignatures: new WeakMap() });
    const project = (ids: string[]) => ({
      title: 'Example SI', settings: {}, references: [], compounds: [], readStructure: async () => '',
      sections: [{ id: 's1', type: 'data', name: 'Compounds', data: { id_table: ids }, items: [] }], anchored: new Map(),
    });
    const a = await make()(project(['1', '2']));
    const b = await make()(project(['2', '1']));
    expect(a).not.toBe(b);
  });
});

/** A library place in memory, with its PDFs. */
function memoryPlace(files: Record<string, Uint8Array> = {}, text: string | null = null): LibraryPlace & { files: Record<string, Uint8Array>; text: string | null } {
  const p = {
    files, text,
    async read() { return p.text; },
    async write(t: string) { p.text = t; },
    async readFile(name: string) { return p.files[name] ?? null; },
    async writeFile(name: string, data: Uint8Array) { p.files[name] = data; },
    async removeFile(name: string) { delete p.files[name]; },
    async where() { return 'memory'; }, async filePath() { return null; },
  };
  return p;
}
describe('Library Location takes the attached PDFs to the new place', () => {
  const withPdf = () => libraryText({ ...emptyLibrary(), references: [{ id: 'r-1', type: 'article', title: 'A textbook paper', authors: [], added: 1, modified: 1, pdf: 'r-1.pdf' } as never] });
  it('copies each PDF, and keeps the one at the old place', async () => {
    const from = memoryPlace({ 'r-1.pdf': new Uint8Array([1, 2, 3]) }, withPdf());
    const to = memoryPlace();
    const lib = new Library(from, 0);
    await lib.moveTo(to);
    expect(lib.place).toBe(to);
    expect([...to.files['r-1.pdf']]).toEqual([1, 2, 3]);
    expect(from.files['r-1.pdf']).toBeDefined();
    expect(parseLibrary(to.text).references[0].pdf).toBe('r-1.pdf');
  });
  it('a PDF that can\'t be copied leaves the library where it was, and says so', async () => {
    const from = memoryPlace({ 'r-1.pdf': new Uint8Array([1, 2, 3]) }, withPdf());
    const to = memoryPlace();
    to.writeFile = async () => { throw new Error('The folder is read-only'); };
    const lib = new Library(from, 0);
    await expect(lib.moveTo(to)).rejects.toThrow(/r-1\.pdf/);
    expect(lib.place).toBe(from);
    expect(to.text).toBeNull();
    expect(from.files['r-1.pdf']).toBeDefined();
  });
});

describe('Attach Descriptors keeps the signature of the structure it weighed', () => {
  it('an edit while the masses are worked out leaves the text marked as for the old structure', async () => {
    const { doc, o, frag } = ethanol();
    const before = descriptorSig(doc, frag, plainMeasure(doc), [], false);
    const sigs: string[] = [];
    const attachDescriptors = runnable<(frags: Set<number>[]) => Promise<void>>(body('async function attachDescriptors('), 'attachDescriptors', {
      chosenStructures: () => [frag], WHY: {}, flash: () => {}, chem: { ready: true }, sameDrawing: () => ({ left: () => false }),
      repeatGroups: () => [], newDescriptors: () => ['formula'], descriptorSig, descriptorName: async () => null, doc,
      // ethanol, C2H6O, weighed; the oxygen made a nitrogen before the answer comes back
      weighed: async () => { doc.edit('N', () => doc.updateAtom(o, { z: 7 })); return { r: { formula: 'C2H6O' } }; },
      adductSel: { value: '' }, descriptorRuns: () => textRuns('C2H6O'), analysisPrefs: () => ({}), benchOf: () => undefined,
      lookCaption: (_d: Doc, _role: string, _f: Set<number>, runs: unknown, extra: { sig: string }) => { sigs.push(extra.sig); return { x: 0, y: 0, runs, justify: 'left' }; },
      placeAttached: () => {}, editor: { measure: () => plainMeasure(doc), clearSelection: () => {}, sel: { captions: new Set() }, changed: () => {} },
    });
    await attachDescriptors([frag]);
    expect(descriptorSig(doc, frag, plainMeasure(doc), [], false)).not.toBe(before);
    expect(sigs).toEqual([before]);
  });
});

/** Methane as a V2000 molfile. */
const METHANE = '\n  Example\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n';
describe('an RXN paste with a species that can\'t be read changes nothing', () => {
  it('the first species is not left on the page', async () => {
    const bad = '\n  Example\n\n  not a counts line\nM  END\n';
    expect(readMolfile(METHANE)).not.toBeNull();
    expect(readMolfile(bad)).toBeNull();
    const rxn = `$RXN\n\n      Example\n\n  1  1\n$MOL\n${METHANE}$MOL\n${bad}`;
    // (the starting material reads; the product doesn't)
    expect(readMolfile(parseRxn(rxn)!.reactants[0])).not.toBeNull();
    expect(readMolfile(parseRxn(rxn)!.products[0])).toBeNull();
    const doc = new Doc();
    const flashes: string[] = [];
    const pasteReaction = runnable<(t: string, c: { x: number; y: number }) => Promise<boolean>>(body('async function pasteReaction('), 'pasteReaction', {
      isRxn, parseRxn, splitReactionSmiles, readMolfile, addMolfile, atomsBox, doc, chem: {}, sameDrawing: () => ({ left: () => false }),
      flash: (m: string) => flashes.push(m), finishTyping: () => {}, renderer: { useStyle: () => {} },
      editor: { measure: () => plainMeasure(doc), cleanUpReaction: () => {}, placeClear: () => {} },
      placingPage: () => null, selectPastedReaction: () => {}, keepPasteInside: async () => {},
    });
    await pasteReaction(rxn, { x: 0, y: 0 });
    expect(doc.atoms.size).toBe(0);
    expect(doc.arrows.size).toBe(0);
    expect(flashes.join(' ')).toMatch(/could not be read/);
  });
});

describe('Clear Atom Map walks each selected structure once', () => {
  it('a selected 300-atom chain is walked once, not once per atom', async () => {
    const doc = new Doc();
    const ids = doc.edit('chain', () => {
      const out = [doc.addAtom(0, 0).id];
      for (let i = 1; i < 300; i++) { const a = doc.addAtom(i * L, 0); doc.addBond(out[i - 1], a.id, 1); out.push(a.id); }
      for (const id of out) doc.updateAtom(id, { mapNo: 1 });
      return out;
    });
    let walks = 0;
    const fragmentOf = doc.fragmentOf.bind(doc);
    doc.fragmentOf = (id: number) => { walks++; return fragmentOf(id); };
    const src = body('async function clearAtomMapCommand(').replace("await import('./morph/atom-map')", 'await atomMap()');
    const clear = runnable<() => Promise<void>>(src, 'clearAtomMapCommand', {
      finishTyping: () => {}, sameDrawing: () => ({ left: () => false }), flash: () => {}, WHY: {}, doc,
      atomMap: async () => ({ clearAtomMap: (d: Doc, scope?: Set<number>) => { for (const id of scope ?? d.atoms.keys()) d.updateAtom(id, { mapNo: undefined }); } }),
      editor: { sel: { atoms: new Set(ids) }, changed: () => {} },
    });
    await clear();
    expect(walks).toBe(1);
    expect([...doc.atoms.values()].some((a) => a.mapNo)).toBe(false);
  });
});

describe('Number Compounds refuses a start it could never count from', () => {
  it('a 310-digit number, a roman numeral past 3999 and a long run of letters are not starts', () => {
    expect(parseIdStart('9'.repeat(310), 'numbers')).toBeNull();
    expect(parseIdStart('9'.repeat(310), 'roman')).toBeNull();
    expect(parseIdStart('5000', 'ROMAN')).toBeNull();
    expect(parseIdStart('z'.repeat(300), 'lower')).toBeNull();
    // (3999 is MMMCMXCIX, the largest written with the usual seven letters)
    expect(parseIdStart('3999', 'roman')).toBe(3999);
    expect(parseIdStart('mmmcmxcix', 'roman')).toBe(3999);
    expect(parseIdStart('12', 'numbers')).toBe(12);
  });
});

describe('Copy Reaction as RXN takes a species whose SMILES was too deep to write', () => {
  const rows = [
    // (read by the engine, its SMILES left out as too deeply nested: a formula, no SMILES)
    { role: 'Starting material', name: 'A', atoms: [1], molblock: METHANE, formula: 'CH4', smiles: '' },
    { role: 'Product', name: 'B', atoms: [2], molblock: METHANE, formula: 'CH4', smiles: 'C' },
  ];
  const make = (copied: string[], flashes: string[]) => runnable<(as: 'smiles' | 'rxn') => Promise<void>>(body('async function copyReaction('), 'copyReaction', {
    chem: { ready: true }, pickedStep: () => ({}), stepSpecies: async () => rows, flash: (m: string) => flashes.push(m),
    reactionSmiles, rxnBlock, copyText: async (t: string) => { copied.push(t); },
  });
  it('copies it as an RXN file', async () => {
    const copied: string[] = [], flashes: string[] = [];
    await make(copied, flashes)('rxn');
    expect(copied).toHaveLength(1);
    expect(copied[0].startsWith('$RXN')).toBe(true);
  });
  it('as SMILES it says why it can\'t', async () => {
    const copied: string[] = [], flashes: string[] = [];
    await make(copied, flashes)('smiles');
    expect(copied).toHaveLength(0);
    expect(flashes.join(' ')).toMatch(/can't be written as SMILES/);
  });
});

describe('a WebP picture goes only into the drawing it was inserted in', () => {
  it('another slide come up while it is read: nothing is placed', async () => {
    const shapes: unknown[] = [];
    let ready: (b: Uint8Array) => void = () => {};
    const doc = { contentsKey: {} as object, edit: (_l: string, f: () => void) => f(), addShape: (s: object) => { shapes.push(s); return { id: shapes.length, ...s }; } };
    const flashes: string[] = [];
    const sameDrawing = () => { const key = doc.contentsKey; return { left: () => doc.contentsKey !== key }; };
    const placePicture = runnable<(b: Uint8Array, mime: string, at: null) => void>(body('function placePicture('), 'placePicture', {
      webpToPng: () => new Promise((r) => { ready = r; }), sameDrawing, flash: (m: string) => flashes.push(m), doc,
      finishTyping: () => {}, imageSize: () => ({ w: 10, h: 10 }), deckNow: () => null, renderer: { width: 100, height: 100, view: { scale: 1 } },
      pasteCentre: () => ({ x: 0, y: 0 }), dataUrl: () => 'data:image/png;base64,', editor: { changed: () => {} }, showableSrc: () => true,
    });
    placePicture(new Uint8Array([1]), 'image/webp', null);
    doc.contentsKey = {};
    ready(new Uint8Array([2]));
    await tick();
    expect(shapes).toHaveLength(0);
  });
});

describe('Batch Convert writes nothing when every input failed', () => {
  it('a SMILES list with nothing converted leaves the chosen file alone', async () => {
    const written: unknown[] = [], flashes: string[] = [];
    const batchConvert = runnable<() => Promise<void>>(body('async function batchConvert('), 'batchConvert', {
      openManyBytesDialog: async () => [{ name: 'list.smi', bytes: new Uint8Array([1]) }], showError: async () => {}, isTauri: () => false, iPadApp: false,
      ask: async () => ({ format: 'smi', dpi: '300' }), batchChoices: {}, BATCH_FORMATS: [], BATCH_INPUTS: [], chem: { ready: true }, doc: { style: {} },
      pickFolder: async () => null, saveFileDialog: async () => ({ ref: { kind: 'none' }, name: 'list.smi' }), withExtension: (n: string) => n,
      pathExists: async () => false, joinPath: (a: string, b: string) => `${a}/${b}`, readBatchFile: async () => { throw new Error('unreadable'); },
      smilesLine: async () => null, writeBatchItem: async () => null, keepDrawingInPictures: false, freeBatchName: async () => 'x', uniqueName: () => 'x',
      writeFile: async (...a: unknown[]) => { written.push(a); }, zipSync: () => new Uint8Array(), baseName: (p: string) => p, flash: (m: string) => flashes.push(m),
    });
    await batchConvert();
    expect(written).toHaveLength(0);
    expect(flashes.at(-1)).toMatch(/Nothing was converted/);
  });
});
