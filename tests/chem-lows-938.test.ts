// @vitest-environment jsdom
//
// Coordination batch 938: structure chemistry low-severity fixes. One describe per topic; every
// expected chemistry value has its source beside it (never taken from running the code).

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { countElectrons } from '../src/chem/electrons';
import { SPECIES_ENTRIES } from '../src/chem/species-list';
import { captionChemWarning, readSpecies, speciesFormula } from '../src/chem/species';
import { textRuns } from '../src/chem/arrow-text';
import { genericSites, buildVariant } from '../src/chem/markush';
import { addStructures, CompoundLibraryWindow, fillDetails, mergeDetails, type CompoundLibraryHost, type StructureIn } from '../src/ui/compound-library';
import { emptyLibrary, type LibraryData } from '../src/library/library';
import type { Library } from '../src/library/library-store';
import { rGroupGrid } from '../src/ui/rgroup-grid';
import { foundIn } from '../src/library/structures';
import { GLOSSARY } from '../src/kb/glossary';
import { ligandTemplateFor } from '../src/chem/expand';
import { labelTip } from '../src/chem/label-tip';

vi.mock('../src/render/picture', () => ({ recordPicture: () => ({}), pictureSvg: () => '<svg xmlns="http://www.w3.org/2000/svg"/>' }));

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  (globalThis as { Path2D?: unknown }).Path2D ??= class { addPath() {} moveTo() {} lineTo() {} closePath() {} arc() {} rect() {} bezierCurveTo() {} quadraticCurveTo() {} };
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});
afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); });

/** A module that may not exist yet, loaded when the test runs (so a missing one fails its own test, not the whole file). */
const later = (name: string) => import(/* @vite-ignore */ '../src/' + name);
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** Waits until a check holds (an import loads its reader on first use). */
const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await tick(10); };

describe('Electron count: labels with several donors or a contracted group', () => {
  /** A metal row (Pd at x = 0, 80, 160 ...) each bonded to one label atom in the middle (at the first metal's right). */
  const bridged = (label: string, metals: number) => {
    const doc = new Doc();
    let first = 0;
    doc.edit('bridge', () => {
      const ms = Array.from({ length: metals }, (_, i) => doc.addAtom(i * 80, i % 2 ? 60 : 0, 46));
      const l = doc.addAtom(40, 30, 6, { label });
      for (const m of ms) doc.addBond(m.id, l.id, 1);
      first = ms[0].id;
    });
    return countElectrons(doc, first);
  };
  const on = (label: string, group: string) => {
    const doc = new Doc();
    let pd = 0;
    doc.edit('c', () => {
      const m = doc.addAtom(0, 0, 46);
      const l = doc.addAtom(40, 0, 6, { label, group });
      doc.addBond(m.id, l.id, 1);
      pd = m.id;
    });
    return countElectrons(doc, pd)[0].ligands.map((r) => r.type);
  };

  it('gives a dppm drawn between two metals one L each, not L2 to both', () => {
    // dppm, Ph2PCH2PPh2, has two P donors, each a neutral two-electron L donor in the covalent bond
    // classification (J. Organomet. Chem. 1995, 500, 127); bridging two metals (μ-dppm) it gives one to each.
    expect(bridged('dppm', 2).map((c) => c.ligands.map((r) => r.type))).toEqual([['L'], ['L']]);
  });

  it('leaves no metal with nothing when a dppm is drawn to three', () => {
    // every metal the label is bonded to is bonded to a P donor (same classification), so each has an L
    const got = bridged('dppm', 3);
    expect(got).toHaveLength(3);
    expect(got.map((c) => c.ligands.map((r) => r.type))).toEqual([['L'], ['L'], ['L']]);
  });

  it('gives the two metals an acac bridges the same count, whatever the atom order', () => {
    // acac is an LX ligand (J. Chem. Educ. 2014, 91, 807); the drawing does not say which metal has the X,
    // so each keeps the whole label and identical metals read identically
    const got = bridged('acac', 2);
    expect(got.map((c) => c.ligands.map((r) => r.type))).toEqual([['LX'], ['LX']]);
    expect(got[0].oxidation).toBe(got[1].oxidation);
  });

  it('counts a contracted label named Ind by the group it keeps, not as the library indenyl', () => {
    // A propyl group on Pd is one X ligand, a σ-alkyl (covalent bond classification, J. Organomet.
    // Chem. 1995, 500, 127); the same label over the indenyl group stays η5-indenyl, L2X.
    expect(on('Ind', 'CCC')).toEqual(['X']);
    expect(on('Ind', 'C1C=Cc2ccccc12')).toEqual(['L2X']);
  });

  it('knows its group when it is written another way: bracketed hydrogens, Kekulé fused rings', () => {
    // the same indenyl, and BINAP as a Kekulé SMILES (a diphosphine, L2: same classification)
    expect(on('Ind', '[CH]1C=Cc2ccccc12')).toEqual(['L2X']);
    const ph = 'C5=CC=CC=C5';
    expect(on('BINAP', `P(${ph})(${ph})C1=CC=C2C=CC=CC2=C1C3=C(P(${ph})${ph})C=CC4=CC=CC=C34`)).toEqual(['L2']);
    expect(on('dppm', `P(${ph})(${ph})[CH2]P(${ph})${ph}`)).toEqual(['L2']);
  });

  it('keeps the pincer class under the label PNP when the group has the same donors', () => {
    // a PNP pincer (two phosphine arms on a pyridine) is a neutral tridentate donor, L3, whatever its
    // alkyl groups (same classification); an iPr pincer is not the tBu one the name is listed with
    expect(on('PNP', 'P(C(C)C)(C(C)C)CC1=NC(CP(C(C)C)C(C)C)=CC=C1')).toEqual(['L3']);
    // a label over a group with other donors is read by its group: PMe2 on the metal is a phosphido, X
    expect(on('PNP', 'P(C)C')).toEqual(['X']);
  });

  it('reads a typed Cp over the neutral ring group as that group, and over Cp as η5-Cp', () => {
    // C1=CC=C[CH]1 is a one-bond ring with a radical carbon, not the cyclopentadienyl anion Cp is
    // listed as: counted by what is drawn, an X (σ-bonded ring); the Cp group itself stays L2X
    expect(on('Cp', 'C1=CC=C[CH]1')).toEqual(['X']);
    expect(on('Cp', 'C1C=CC=C1')).toEqual(['L2X']);
  });

  it('expands a contracted Ind over a propyl group to its own group, and shows its own tip', () => {
    const at = (group: string) => {
      const doc = new Doc();
      let a!: ReturnType<Doc['addAtom']>;
      doc.edit('e', () => {
        const m = doc.addAtom(0, 0, 46);
        a = doc.addAtom(40, 0, 6, { label: 'Ind', group });
        doc.addBond(m.id, a.id, 1);
      });
      return { doc, a };
    };
    expect(ligandTemplateFor(at('C1C=Cc2ccccc12').doc, at('C1C=Cc2ccccc12').a)).not.toBeNull();
    const p = at('CCC');
    expect(ligandTemplateFor(p.doc, p.a)).toBeNull();
    // the tip: the group's formula (propyl C3H7), not the indenyl entry's
    expect(labelTip('Ind', [1], 'CCC')?.formula).toBe('C3H7');
    expect(labelTip('Ind', [1], 'CCC')?.ligand).toBeUndefined();
    expect(labelTip('Ind', [1])?.formula).toBe('C9H7');
  });
});

describe('Curated reagent names', () => {
  it('use American spelling for aluminum', () => {
    expect(SPECIES_ENTRIES.filter((e) => /aluminium/i.test(e.name ?? '')).map((e) => e.name)).toEqual([]);
    expect(SPECIES_ENTRIES.some((e) => e.name === 'lithium aluminum hydride')).toBe(true);
  });

  it('use it in the glossary too', () => {
    expect(GLOSSARY.filter((e) => /aluminium/i.test(`${e.term} ${e.full} ${e.meaning}`)).map((e) => e.term)).toEqual([]);
    expect(GLOSSARY.find((e) => e.term === 'DIBAL')?.full).toBe('Diisobutylaluminum hydride');
  });
});

describe('Counterion valence warning', () => {
  it('names the Settings tab and option that exist', () => {
    const doc = new Doc();
    const cap = doc.edit('t', () => doc.addCaption({ x: 100, y: 100, runs: textRuns('BF4'), justify: 'left' }));
    const w = captionChemWarning(doc, cap) ?? '';
    expect(w).toContain('Settings ▸ Structure Drawing ▸ Add charges to counterions typed as text.');
  });
});

describe('Copy as SMILES', () => {
  const steps = (over: Partial<import('../src/chem/copy-smiles').CopySmilesSteps> = {}): import('../src/chem/copy-smiles').CopySmilesSteps => ({
    toSmiles: async () => 'CCO', problem: () => null, confirmLoose: async () => true, left: () => false, whyNot: 'no structure', ...over,
  });

  it('says why when the engine refuses the structure, instead of throwing', async () => {
    const { smilesToCopy } = await later('chem/copy-smiles');
    const got = await smilesToCopy('mol', steps({ toSmiles: () => Promise.reject(new Error('This structure has more atoms in a row than the engine can handle.')) }));
    expect(got).toMatchObject({ say: expect.stringContaining('more atoms in a row') });
  });

  it('says why when the loose form is refused too', async () => {
    const { smilesToCopy } = await later('chem/copy-smiles');
    const got = await smilesToCopy('mol', steps({
      toSmiles: (_mb, loose) => (loose ? Promise.reject(new Error('refused')) : Promise.resolve(null)),
      problem: () => ['Carbon has too many bonds.'],
    }));
    expect(got).toMatchObject({ say: expect.stringContaining('refused') });
  });

  it('copies nothing when another drawing came up while it waited', async () => {
    const { smilesToCopy } = await later('chem/copy-smiles');
    expect(await smilesToCopy('mol', steps({ left: () => true }))).toBeNull();
    expect(await smilesToCopy('mol', steps({ toSmiles: () => Promise.reject(new Error('x')), left: () => true }))).toBeNull();
  });

  it('gives the SMILES when the engine answers', async () => {
    const { smilesToCopy } = await later('chem/copy-smiles');
    expect(await smilesToCopy('mol', steps())).toEqual({ smiles: 'CCO' });
  });
});

describe('Contract Label nicknames', () => {
  // loaded when the tests run, so the file still loads on code that predates the module
  let nicknameFinder!: typeof import('../src/chem/nickname-names').nicknameFinder;
  it('asks the engine again after a call failed, and says it could not check', async () => {
    ({ nicknameFinder } = await later('chem/nickname-names'));
    let failing = true;
    const find = nicknameFinder({
      ready: () => true,
      signature: () => 'C2',
      nicknames: () => [['Et', 'CC']],
      key: async (smiles) => { if (failing && smiles === 'CC') throw new Error('The chemistry engine restarted.'); return smiles; },
    });
    // (null, not "no names": a name typed for the group can't be called another group's)
    expect(await find('CC')).toBeNull();
    failing = false;
    expect(await find('CC')).toEqual(['Et']);
  });

  it('says nothing could be checked while the engine is not ready', async () => {
    ({ nicknameFinder } = await later('chem/nickname-names'));
    const find = nicknameFinder({ ready: () => false, signature: () => 'C2', nicknames: () => [['Et', 'CC']], key: async (s) => s });
    expect(await find('CC')).toBeNull();
  });

  it('keeps the names of the other nicknames when one fails every time, asking again only about it', async () => {
    ({ nicknameFinder } = await later('chem/nickname-names'));
    const calls: string[] = [];
    const find = nicknameFinder({
      ready: () => true,
      signature: () => 'C2',
      nicknames: () => [['Bad', 'C(C)'], ['Et', 'CC'], ['Ethyl', 'C-C']],
      key: async (smiles) => { calls.push(smiles); if (smiles === 'C(C)') throw new Error('refused'); return smiles === 'C-C' ? 'CC' : smiles; },
    });
    // a group that matches a nickname that did work is found, and the failed one is not tried for it again until asked
    expect(await find('CC')).toEqual(['Et', 'Ethyl']);
    const first = calls.length;
    expect(await find('CC')).toEqual(['Et', 'Ethyl']);
    // the second use asked about the group and the one failed nickname only, not all three again
    expect(calls.slice(first)).toEqual(['CC', 'C(C)']);
    // a group nothing matched can't be said to have no name while one nickname could not be checked
    expect(await find('XX')).toBeNull();
  });

  it('does not call a typed built-in name another group\'s when the names could not be checked', async () => {
    const { Editor } = await import('../src/editor/editor');
    const { Renderer } = await import('../src/render/renderer');
    const chain = () => {
      const doc = new Doc();
      const ids: number[] = [];
      doc.edit('c', () => {
        const a = doc.addAtom(0, 0), b = doc.addAtom(14, 0), c = doc.addAtom(28, 0);
        doc.addBond(a.id, b.id, 1); doc.addBond(b.id, c.id, 1);
        ids.push(b.id, c.id);
      });
      const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
      host.append(scene, overlay);
      document.body.append(host);
      const ed = new Editor(doc, new Renderer(scene, overlay), host);
      ed.paused = true;
      for (const id of ids) ed.sel.atoms.add(id);
      return ed;
    };
    // checked, and the group is not Et's: the old message; unchecked: says so instead
    expect(chain().contractLabel('Ph', [], true)).toMatch(/already an abbreviation for a different group/);
    expect(chain().contractLabel('Ph', [], false)).toMatch(/Could not check/);
    expect(chain().contractLabel('Et', ['Et'], false)).toBeNull();
    // a name that is not built in is accepted either way
    expect(chain().contractLabel('Grp938', [], false)).toBeNull();
  });
});

describe('Match Focal Points', () => {
  /** A two-atom structure with its first atom at (x, y). */
  const pair = (doc: Doc, x: number, y: number): Set<number> => {
    const a = doc.addAtom(x, y), b = doc.addAtom(x + 10, y);
    doc.addBond(a.id, b.id, 1);
    return new Set([a.id, b.id]);
  };

  it('picks the same reference whatever order the structures are given in', async () => {
    const { focalReference } = await later('chem/focal');
    const doc = new Doc();
    const bl = doc.style.bondLength;
    let a = new Set<number>(), b = new Set<number>(), c = new Set<number>();
    doc.edit('s', () => { a = pair(doc, 5 * bl, 0); b = pair(doc, 2 * bl, 1.5 * bl); c = pair(doc, 0, 3 * bl); });
    // the top row is A and B (within two bond lengths of the highest); B is the leftmost of them
    expect(focalReference(doc, [a, b, c])).toBe(b);
    expect(focalReference(doc, [c, b, a])).toBe(b);
    expect(focalReference(doc, [b, c, a])).toBe(b);
  });

  it('accepts only a spot a focal point can be: bonded atoms or a whole ring', async () => {
    const { validFocalSpot } = await later('chem/focal');
    const doc = new Doc();
    let chain: number[] = [], ring: number[] = [], other = 0;
    doc.edit('s', () => {
      chain = [0, 1, 2].map((i) => doc.addAtom(i * 20, 0).id);
      doc.addBond(chain[0], chain[1], 1); doc.addBond(chain[1], chain[2], 1);
      ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(200 + Math.cos(i * Math.PI / 3) * 20, Math.sin(i * Math.PI / 3) * 20).id);
      ring.forEach((id, i) => doc.addBond(id, ring[(i + 1) % 6], 1));
      other = doc.addAtom(400, 0).id;
    });
    expect(validFocalSpot(doc, [chain[0]])).toBe(true);
    expect(validFocalSpot(doc, [chain[0], chain[1]])).toBe(true);
    expect(validFocalSpot(doc, [chain[0], chain[2]])).toBe(false); // not bonded to each other
    expect(validFocalSpot(doc, ring)).toBe(true);
    expect(validFocalSpot(doc, ring.slice(0, 5))).toBe(false); // part of a ring
    expect(validFocalSpot(doc, [chain[0], other])).toBe(false); // two structures
  });
});

describe('Compound Library: salts in the canvas files', () => {
  it('finds a drawn salt as one structure with both ions, as the library keeps it', () => {
    // Methylammonium bromide, CH3NH3+ Br− (PubChem CID 3014526, methylamine hydrobromide, CH6BrN). The bromide is drawn beside the
    // cation, grouped with it.
    const d = new Doc();
    d.edit('salt', () => {
      const n = d.addAtom(0, 0, 7, { charge: 1, grp: 1 }), c = d.addAtom(14, 0, 6, { grp: 1 });
      d.addBond(n.id, c.id, 1);
      d.addAtom(-28, 0, 35, { charge: -1, grp: 1 });
    });
    const found = foundIn(d, { kind: 'drawing' });
    expect(found).toHaveLength(1);
    const symbols = found[0].molblock.split('\n').filter((l) => /^\s*-?\d+\.\d+\s+-?\d+\.\d+\s+-?\d+\.\d+\s+[A-Z]/.test(l)).map((l) => l.trim().split(/\s+/)[3]).sort();
    expect(symbols).toEqual(['Br', 'C', 'N']);
  });
});

describe('Compound Library: SD files', () => {
  const MOL = 'x\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\nM  END\n';
  const window_ = async (over: Partial<Record<keyof CompoundLibraryHost, unknown>>) => {
    let data: LibraryData = addStructures(emptyLibrary(), [{ molfile: MOL, smiles: 'C', formula: 'CH4', mw: 16.04, label: '1' } as StructureIn], '', 1).lib;
    const lib = { load: async () => {}, get now() { return data; }, onChange: () => () => {}, change: (f: (l: LibraryData) => LibraryData) => { data = f(data); }, problem: '' } as unknown as Library;
    const flash = vi.fn();
    const host = {
      flash, selected: vi.fn(), numbered: vi.fn(), fromText: vi.fn(), fromMolfiles: vi.fn(), insert: vi.fn(() => ''), insertsInto: () => 'the drawing',
      picture: vi.fn(() => null), contains: vi.fn(), openFile: vi.fn(), pickSdf: vi.fn(), saveSdf: vi.fn(),
      fileName: () => '', location: vi.fn(async () => {}), ...over,
    } as unknown as CompoundLibraryHost;
    await new CompoundLibraryWindow(lib, host).open([]);
    const click = (name: string) => [...[...document.querySelectorAll('dialog.compound-library')].at(-1)!.querySelectorAll('button')].find((x) => x.textContent === name)!.click();
    return { flash, click, data: () => data };
  };

  it('says so when the file cannot be written, with no failed promise left behind', async () => {
    const w = await window_({ saveSdf: vi.fn(() => Promise.reject(new Error('The disk is full.'))) });
    w.click('Export SD File…');
    await tick(10);
    expect(w.flash).toHaveBeenCalledWith(expect.stringContaining('The disk is full.'), expect.anything());
  });

  it('says the reason when the file system refuses with plain text, as the desktop app does', async () => {
    const w = await window_({ saveSdf: vi.fn(() => Promise.reject('Permission denied (os error 13)')) });
    w.click('Export SD File…');
    await tick(10);
    expect(w.flash).toHaveBeenCalledWith(expect.stringContaining('Permission denied'), expect.anything());
  });

  const SD = (...records: string[]) => records.map((r) => `rec\n  test\n\n${MOL.split('\n').slice(3).join('\n')}${r}$$$$\n`).join('');

  it('says why when the SD file cannot be read, instead of leaving "Reading…" showing', async () => {
    const w = await window_({
      pickSdf: vi.fn(async () => ({ name: 'a.sdf', text: SD('') })),
      fromMolfiles: vi.fn(() => Promise.reject(new Error('The chemistry engine is not running.'))),
    });
    w.click('Import SD File…');
    await until(() => w.flash.mock.calls.some((c) => String(c[0]).includes('not running')));
    const last = w.flash.mock.calls.at(-1)![0] as string;
    expect(last).toContain('The chemistry engine is not running.');
    expect(last).not.toMatch(/^Reading/);
    const w2 = await window_({ pickSdf: vi.fn(() => Promise.reject(new Error('Could not open the file dialog.'))) });
    w2.click('Import SD File…');
    await until(() => w2.flash.mock.calls.length > 0);
    expect(w2.flash).toHaveBeenCalledWith(expect.stringContaining('Could not open the file dialog.'), expect.anything());
  });

  it('keeps what each record of one compound gives, not only the last record', async () => {
    // methane's CAS Registry Number is 74-82-8 (CAS Common Chemistry); the second record has a note and no CAS number
    const w = await window_({
      pickSdf: vi.fn(async () => ({ name: 'a.sdf', text: SD('> <CAS>\n74-82-8\n\n', '> <NOTES>\nfrom the second record\n\n') })),
      fromMolfiles: vi.fn(async (m: string[]) => m.map(() => ({ molfile: MOL, smiles: 'C', formula: 'CH4', mw: 16.04 }))),
    });
    w.click('Import SD File…');
    await until(() => !!w.data().compounds.find((x) => x.smiles === 'C')?.cas);
    const c = w.data().compounds.find((x) => x.smiles === 'C')!;
    expect(c.cas).toBe('74-82-8');
    expect(c.notes).toBe('from the second record');
  });

  it('merges the details of two records for one compound', () => {
    const got = mergeDetails({ cas: '', notes: '  ', synonyms: ['a'], tags: ['t'] }, { cas: '74-82-8', notes: 'n', synonyms: ['a', 'b'], tags: ['t', 'u'] });
    expect(got).toEqual({ cas: '74-82-8', notes: 'n', synonyms: ['a', 'b'], tags: ['t', 'u'] });
    expect(mergeDetails({ cas: '1', notes: '', synonyms: [], tags: [] }, { cas: '2', notes: '', synonyms: [], tags: [] }).cas).toBe('1');
  });

  it('counts a note of spaces as empty when filling', () => {
    const c = { cas: ' ', notes: '   ', synonyms: [] as string[], tags: [] as string[] };
    expect(fillDetails(c, { cas: '74-82-8', notes: 'n', synonyms: [], tags: [] }, 5)).toMatchObject({ cas: '74-82-8', notes: 'n' });
  });
});

describe('Text-box metal formulas with donor ligands', () => {
  // Formulas counted from each compound's name: the metal salt plus the neutral ligands, with
  // acetonitrile C2H3N, pyridine C5H5N, tetrahydrofuran C4H8O, dimethyl sulfoxide C2H6OS,
  // 2,2'-bipyridine C10H8N2 and 1,2-dimethoxyethane C4H10O2 (PubChem CIDs 6342, 1049, 8028, 679,
  // 1474, 8071).
  const cases: [string, string][] = [
    ['PdCl2(MeCN)2', 'C4H6Cl2N2Pd'],
    ['PdCl2(py)2', 'C10H10Cl2N2Pd'],
    ['MgBr2(THF)2', 'C8H16Br2MgO2'],
    ['PtCl2(DMSO)2', 'C4H12Cl2O2PtS2'],
    ['Pd(bpy)Cl2', 'C10H8Cl2N2Pd'],
    ['NiCl2(DME)', 'C4H10Cl2NiO2'],
  ];
  it('reads each as the metal salt with its ligands', () => {
    for (const [text, formula] of cases) {
      const sp = readSpecies(text);
      expect(sp, text).not.toBeNull();
      expect(sp ? speciesFormula(sp) : '', text).toBe(formula);
    }
  });

  it('reads a ligand written in brackets, not one run into the formula', () => {
    // PdMeCN may as well be methylpalladium cyanide, so it is left unread (as before)
    expect(readSpecies('PdMeCN')).toBeNull();
    expect(readSpecies('PdCl2(MeCN)2')).not.toBeNull();
  });

  it('reads a σ-bonded mesityl beside a mesitylene as the mesityl', () => {
    // RuCl(Mes)(mes): Ru, Cl, 2,4,6-trimethylphenyl C9H11 and mesitylene C9H12 (PubChem CID 7947)
    // make C18H23ClRu.
    const sp = readSpecies('RuCl(Mes)(mes)');
    expect(sp ? speciesFormula(sp) : null).toBe('C18H23ClRu');
  });
});

describe('R-group grid paste', () => {
  const box = (g: HTMLElement, label: string) => g.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  const paste = (i: HTMLInputElement, text: string) => {
    const e = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: { getData: (t: string) => string } };
    e.clipboardData = { getData: () => text };
    i.dispatchEvent(e);
    return e.defaultPrevented;
  };

  it('pastes a row that ends with an empty cell as cells', () => {
    const g = rGroupGrid(['R1', 'R2'], []);
    document.body.append(g.el);
    expect(paste(box(g.el, 'Compound 1 R1'), 'Me\t')).toBe(true);
    expect(box(g.el, 'Compound 1 R1').value).toBe('Me');
    expect(box(g.el, 'Compound 1 R2').value).toBe('');
    // one cell copied from a table, with its line break, is still typed into the box
    expect(paste(box(g.el, 'Compound 2 R1'), 'Me\r\n')).toBe(false);
    g.el.remove();
  });

  it('does not clear the next box when a single row ends in a tab (Excel does, a text source does not mean it)', () => {
    const g = rGroupGrid(['R1', 'R2'], []);
    document.body.append(g.el);
    box(g.el, 'Compound 1 R2').value = 'Cl';
    box(g.el, 'Compound 1 R2').dispatchEvent(new Event('input', { bubbles: true }));
    paste(box(g.el, 'Compound 1 R1'), 'Me\t');
    expect(box(g.el, 'Compound 1 R1').value).toBe('Me');
    expect(box(g.el, 'Compound 1 R2').value).toBe('Cl');
    // a lone tab writes nothing
    paste(box(g.el, 'Compound 1 R1'), '\t');
    expect(box(g.el, 'Compound 1 R1').value).toBe('Me');
    expect(box(g.el, 'Compound 1 R2').value).toBe('Cl');
    // an empty cell inside the row still clears, as a block copied from a table means it
    paste(box(g.el, 'Compound 1 R1'), '\tBr');
    expect(box(g.el, 'Compound 1 R1').value).toBe('');
    expect(box(g.el, 'Compound 1 R2').value).toBe('Br');
    // spaces round a cell are not kept
    paste(box(g.el, 'Compound 1 R1'), 'Et \tPr ');
    expect([box(g.el, 'Compound 1 R1').value, box(g.el, 'Compound 1 R2').value]).toEqual(['Et', 'Pr']);
    g.el.remove();
  });

  it('leaves out the empty cells at the end of one row only', async () => {
    const { withoutTrailingBlanks } = await later('ui/paste-cells') as typeof import('../src/ui/paste-cells');
    const blank = (c: string) => c === '';
    expect(withoutTrailingBlanks([['Me', '', '']], blank)).toEqual([['Me']]);
    expect(withoutTrailingBlanks([['', '']], blank)).toEqual([]);
    expect(withoutTrailingBlanks([['', 'Cl', '']], blank)).toEqual([['', 'Cl']]);
    expect(withoutTrailingBlanks([['Me', ''], ['Et', '']], blank)).toEqual([['Me', ''], ['Et', '']]);
  });

  it('trims the cells of text pasted into the SI Project tables too', async () => {
    const { parseTextTable } = await later('io/table-clip');
    expect(parseTextTable('Me \tEt')?.[0].map((c: { runs: { text: string }[] }) => c.runs[0].text)).toEqual(['Me', 'Et']);
  });

  it('tells cells from one cell the same way for the SI Project tables', async () => {
    const { isCellBlock } = await later('ui/paste-cells');
    expect([isCellBlock('Me\t'), isCellBlock('\tCl'), isCellBlock('a\nb'), isCellBlock('Me\n'), isCellBlock('Me')]).toEqual([true, true, true, false, false]);
  });
});

describe('SD file import', () => {
  it('fills each empty detail from the record, whatever the others hold', async () => {
    const { fillDetails } = await later('ui/compound-library');
    const c = { cas: '', notes: 'kept note', synonyms: [] as string[], tags: [] as string[] };
    const got = fillDetails(c, { cas: '64-17-5', notes: 'from the file', synonyms: ['ethyl alcohol'], tags: ['solvent'] }, 7);
    // (ethanol's CAS Registry Number is 64-17-5)
    expect(got).toMatchObject({ cas: '64-17-5', notes: 'kept note', synonyms: ['ethyl alcohol'], tags: ['solvent'], modified: 7 });
    expect(fillDetails(got, { cas: 'x', notes: 'y', synonyms: ['z'], tags: ['w'] }, 8)).toBe(got);
  });
});

describe('Expand Generic Structure: a group on a ring atom that has a substituent', () => {
  it('draws the new group beside the drawn substituent, not on it', () => {
    // cyclohexane with an OMe on one carbon; a variable Me over three positions put on that same carbon
    const L = 14;
    const doc = new Doc();
    let r: number[] = [], ome = 0, me = 0;
    doc.edit('d', () => {
      r = Array.from({ length: 6 }, (_, i) => doc.addAtom(Math.cos((i * Math.PI) / 3) * L, Math.sin((i * Math.PI) / 3) * L).id);
      r.forEach((id, i) => doc.addBond(id, r[(i + 1) % 6], 1));
      ome = doc.addAtom(2 * L, 0, 0, { label: 'OMe' }).id;
      doc.addBond(r[0], ome);
      const p = doc.addAtom(0, 0, 0, { multi: [r[0], r[1], r[2]], variable: true, ringOf: r });
      me = doc.addAtom(-L, -L, 0, { label: 'Me' }).id;
      doc.addBond(p.id, me);
    });
    const sites = genericSites(doc, doc.atoms.keys());
    const v = buildVariant(doc, doc.atoms.keys(), sites, [r[0]]);
    const m = v.atoms.get(me)!, o = v.atoms.get(ome)!, c = v.atoms.get(r[0])!;
    // still one bond length from its ring atom, and a bond length or so from the OMe
    expect(Math.hypot(m.x - c.x, m.y - c.y)).toBeCloseTo(L, 3);
    expect(Math.hypot(m.x - o.x, m.y - o.y)).toBeGreaterThan(0.9 * L);
  });
});

describe('Expand Generic Structure: groups at crowded ring atoms', () => {
  const L = 14;
  /** A hexagon centered at (cx, cy) with a vertex pointing right; the atoms' ids in order. */
  const hex = (doc: Doc, cx: number, cy: number, start = 0): number[] => {
    const r = Array.from({ length: 6 }, (_, i) => doc.addAtom(cx + Math.cos(start + (i * Math.PI) / 3) * L, cy + Math.sin(start + (i * Math.PI) / 3) * L).id);
    r.forEach((id, i) => doc.addBond(id, r[(i + 1) % 6], 1));
    return r;
  };
  const place = (doc: Doc, ring: number[], at: number) => {
    const sites = genericSites(doc, doc.atoms.keys());
    return buildVariant(doc, doc.atoms.keys(), sites, [at]);
  };

  it('puts a group at a ring fusion outside both rings, not in the middle of the other ring', () => {
    // decalin's skeleton: two fused hexagons (cyclohexane rings sharing a bond), centers 2·L·cos 30° apart
    const doc = new Doc();
    const d = 2 * L * Math.cos(Math.PI / 6);
    let a: number[] = [], b: number[] = [], me = 0;
    doc.edit('d', () => {
      a = hex(doc, 0, 0, Math.PI / 6);
      // the second ring shares a's bond between vertices 5 and 0 (on the right): its center is d to the right
      const shared = [a[5], a[0]];
      const bx = d, by = 0;
      const others = Array.from({ length: 4 }, (_, i) => doc.addAtom(bx + Math.cos(Math.PI + Math.PI / 6 + ((i + 1) * Math.PI) / 3) * L * -1, by + Math.sin(Math.PI + Math.PI / 6 + ((i + 1) * Math.PI) / 3) * L * -1).id);
      b = [shared[1], ...others, shared[0]];
      b.forEach((id, i) => { if (!doc.bondBetween(id, b[(i + 1) % 6])) doc.addBond(id, b[(i + 1) % 6], 1); });
      const p = doc.addAtom(0, 0, 0, { multi: [a[0]], variable: true, ringOf: a });
      me = doc.addAtom(-3 * L, -3 * L, 0, { label: 'Me' }).id;
      doc.addBond(p.id, me);
    });
    const v = place(doc, a, a[0]);
    const m = v.atoms.get(me)!;
    const cA = { x: 0, y: 0 }, cB = { x: d, y: 0 };
    // the ring atom's neighbors are bonded as drawn; the group is one bond length from it
    const f = v.atoms.get(a[0])!;
    expect(Math.hypot(m.x - f.x, m.y - f.y)).toBeCloseTo(L, 3);
    // and is not inside either ring (a ring's middle is a bond length from its own atoms)
    expect(Math.hypot(m.x - cA.x, m.y - cA.y)).toBeGreaterThan(1.4 * L);
    expect(Math.hypot(m.x - cB.x, m.y - cB.y)).toBeGreaterThan(1.4 * L);
  });

  it('puts a group on a ring atom with two substituents in the wider gap farther from the atoms nearby', () => {
    const doc = new Doc();
    let r: number[] = [], me = 0;
    const at = (deg: number, len = L) => ({ x: L + Math.cos((deg * Math.PI) / 180) * len, y: Math.sin((deg * Math.PI) / 180) * len });
    doc.edit('d', () => {
      r = hex(doc, 0, 0);
      // two substituents on the ring atom at (L, 0): at -30° and +30°, so the gaps either side of them are equal
      for (const deg of [-30, 30]) { const q = at(deg); const s = doc.addAtom(q.x, q.y, 0, { label: 'OMe' }); doc.addBond(r[0], s.id); }
      // an atom drawn where the lower gap would put the group (a neighbor's own substituent)
      const q = at(-75, L); doc.addAtom(q.x, q.y, 0, { label: 'Cl' });
      const p = doc.addAtom(0, 0, 0, { multi: [r[0], r[1]], variable: true, ringOf: r });
      me = doc.addAtom(-3 * L, -3 * L, 0, { label: 'Me' }).id;
      doc.addBond(p.id, me);
    });
    const v = place(doc, r, r[0]);
    const m = v.atoms.get(me)!;
    // it went up (the +75° gap), away from the atom at -75°
    expect(m.y).toBeGreaterThan(0.5 * L);
  });
});
