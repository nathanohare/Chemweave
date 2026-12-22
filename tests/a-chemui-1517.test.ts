// @vitest-environment jsdom
//
// The chemistry windows and Find Structure in Files (issues #1517 and #1524): counts of 12 to 19
// before a charge, the ligand Enter uses, SD records with blank items, formulas with subscripts in
// the Compound Library and the Crystal Structure window, and the files a structure search reads.

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { chargeDigitEdits } from '../src/text/charge-digits';
import { findIssues } from '../src/text/chemtext';
import { LigandLibraryWindow } from '../src/ui/ligand-library';
import { ligandByAbbr } from '../src/chem/ligands';
import { CompoundLibraryWindow, addStructures, type CompoundLibraryHost, type StructureIn } from '../src/ui/compound-library';
import { compoundTitle, emptyLibrary, type LibraryData } from '../src/library/library';
import type { Library } from '../src/library/library-store';
import { askCrystal } from '../src/ui/crystal-dialog';
import * as fileIndex from '../src/library/file-index';
import * as structures from '../src/library/structures';
import { ChemClient, type WorkerLike } from '../src/chem/client';
import type { ChemRequest, ChemResponse } from '../src/worker/chem-worker';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { readSdf } from '../src/io/sheet-files';
import { makeMode, openProject, show, tabOf } from './review-batch06-helpers';

const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));
const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await tick(10); };

beforeAll(() => {
  // (what jsdom doesn't have)
  Element.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  const proto = HTMLDialogElement.prototype;
  proto.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.close ??= function (this: HTMLDialogElement, v?: string) { this.removeAttribute('open'); if (v !== undefined) this.returnValue = v; this.dispatchEvent(new Event('close')); };
});

describe('a count of 12 to 19 before a charge', () => {
  // (worked by hand from the rule in IUPAC's Red Book 2005, IR-4.4.2.2: a count of 1 is not written,
  // so the 1 of 12 can't be a count with a charge of 2 after it)
  const raised = (t: string) => chargeDigitEdits(t, () => false).map((e) => t[e.start]).join('');
  it('is all count: nothing of it is raised', () => {
    for (const ion of ['C22H28NaO12+', 'B12H12-', 'C18H20NO15-', 'Fe(CO)12-', 'NaC20H30O19+']) expect(raised(ion), ion).toBe('');
  });
  it('and other two-digit endings still split into a count and a charge', () => {
    for (const ion of ['SO42-', 'Hg22+', 'S2O82-', 'B12H122-', 'PO43-']) expect(raised(ion), ion).toBe(ion.slice(-2));
  });
  it('the chemistry check offers the formula with the whole count lowered, and nothing once it is', () => {
    const t = 'the ion C22H28NaO12+ was seen';
    const flat = findIssues(t, () => ({ pos: 'base', italic: false }) as never);
    expect(flat.map((x) => x.fixed)).toEqual(['C₂₂H₂₈NaO₁₂']);
    const lowered = findIssues(t, (i) => ({ pos: /\d/.test(t[i]) ? 'sub' : 'base', italic: false }) as never);
    expect(lowered).toEqual([]);
  });
});

describe('the Ligand Library search', () => {
  const open = () => {
    const used: string[] = [];
    const w = new LigandLibraryWindow({ useTemplate: (id) => used.push(id), openUrl: () => {}, copyText: () => {} });
    w.open();
    const d = [...document.querySelectorAll('dialog.ligand-library')].at(-1)!;
    const search = d.querySelector<HTMLInputElement>('input[type=search]')!;
    const type = (text: string) => { for (let i = 1; i <= text.length; i++) set(text.slice(0, i)); };
    const set = (v: string) => { search.value = v; search.dispatchEvent(new Event('input')); };
    const picked = () => d.querySelector<HTMLElement>('.lig-card.on')?.dataset.id;
    return { w, d, search, type, set, picked, used };
  };
  it('Enter uses the best match for what is typed, not the one picked at its first letters', () => {
    for (const abbr of ['OTf', 'IPr', 'IMe']) {
      const l = open();
      l.type(abbr);
      const want = ligandByAbbr(abbr)!;
      expect(l.picked(), abbr).toBe(want.id);
      expect(l.d.querySelector('.lig-details .lig-name')!.textContent).toBe(want.name);
      l.search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(l.used, abbr).toEqual([want.tpl]);
    }
  }, 60000); // (a window opened three times, each drawing every ligand's card)
  it('keeps a ligand picked by hand when only the family changes or the box is cleared', () => {
    const l = open();
    l.set('phos');
    const card = l.d.querySelectorAll<HTMLElement>('.lig-card')[3];
    const id = card.dataset.id!;
    card.click();
    expect(l.picked()).toBe(id);
    // (All ligands, clicked again)
    l.d.querySelector<HTMLElement>('.kb-tab')!.click();
    expect(l.picked()).toBe(id);
    // (opened again while it is open)
    l.w.open();
    l.d.querySelector<HTMLElement>('.kb-tab')!.click();
    expect(l.picked()).toBe(id);
    l.set('');
    expect(l.picked()).toBe(id);
    l.w.close();
  });
});

// caffeine, C8H10N4O2 (PubChem CID 2519); the molfile stands in for it (one atom)
const MOL = 'x\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\nM  END\n';
const caffeine: StructureIn = { molfile: MOL, smiles: 'CN1C=NC2=C1C(=O)N(C)C(=O)N2C', formula: 'C8H10N4O2', mw: 194.19 };

async function library(start: StructureIn[], sd = '') {
  let data: LibraryData = start.length ? addStructures(emptyLibrary(), start, '', 1).lib : emptyLibrary();
  const lib = { load: async () => {}, get now() { return data; }, onChange: () => () => {}, change: (f: (l: LibraryData) => LibraryData) => { data = f(data); }, problem: '' } as unknown as Library;
  const host = {
    flash: vi.fn(), selected: vi.fn(async () => start), numbered: vi.fn(), fromText: vi.fn(), insert: vi.fn(() => ''), insertsInto: () => 'the drawing',
    picture: vi.fn(() => null), contains: vi.fn(), openFile: vi.fn(), saveSdf: vi.fn(), fileName: () => '', location: vi.fn(async () => {}),
    pickSdf: vi.fn(async () => ({ name: 'set.sdf', text: sd })), fromMolfiles: vi.fn(async (m: string[]) => m.map(() => ({ ...caffeine }))),
  } as unknown as CompoundLibraryHost & { flash: ReturnType<typeof vi.fn> };
  document.querySelectorAll('dialog').forEach((x) => x.remove());
  await new CompoundLibraryWindow(lib, host).open([]);
  const d = document.querySelector('dialog.compound-library')!;
  return { d, host, data: () => data, click: (name: string) => [...d.querySelectorAll('button')].find((x) => x.textContent === name)!.click() };
}

describe('the Compound Library', () => {
  it('an SD record\'s blank item does not hide a filled one after it', async () => {
    const sd = `${MOL}> <ID>\n\n> <Compound ID>\n12a\n\n> <Name>\n \n\n> <IUPAC Name>\ncaffeine\n\n> <CAS>\n\n> <CAS Number>\n58-08-2\n\n$$$$\n`;
    const w = await library([], sd);
    w.click('Import SD File…');
    await until(() => !!w.data().compounds[0]?.cas);
    expect(w.data().compounds.map((c) => [c.label, c.name, c.cas])).toEqual([['12a', 'caffeine', '58-08-2']]);
  });
  it('shows formulas with subscripts in its table and in Edit Compound', async () => {
    const w = await library([caffeine]);
    const cell = w.d.querySelectorAll('tbody tr td')[3];
    expect(cell.innerHTML).toBe('C<sub>8</sub>H<sub>10</sub>N<sub>4</sub>O<sub>2</sub>');
    w.d.querySelector<HTMLElement>('tbody tr')!.click();
    w.click('Edit…');
    const line = document.querySelector('dialog.compound-edit p.muted')!;
    expect(line.innerHTML).toContain('C<sub>8</sub>H<sub>10</sub>N<sub>4</sub>O<sub>2</sub>');
    expect(line.textContent).toBe('C8H10N4O2, 194.19 g/mol · CN1C=NC2=C1C(=O)N(C)C(=O)N2C');
    // (the search box still finds it as typed, and as the table shows it)
    expect(w.data().compounds[0].formula).toBe('C8H10N4O2');
    const search = w.d.querySelector<HTMLInputElement>('input[type=search]')!;
    for (const [text, n] of [['C8H10N4O2', 1], ['C₈H₁₀N₄O₂', 1], ['C9H10', 0]] as const) {
      search.value = text; search.dispatchEvent(new Event('input'));
      expect(w.d.querySelectorAll('tbody tr[data-id]').length, text).toBe(n);
    }
  });
  it('and in the plain text of a compound with no name: its tip and messages', async () => {
    const w = await library([caffeine]);
    expect(w.d.querySelector<HTMLElement>('tbody tr')!.title.split('\n')[0]).toBe('C₈H₁₀N₄O₂');
    w.click('Add Selected');
    await until(() => w.host.flash.mock.calls.length > 0);
    expect(String(w.host.flash.mock.calls.at(-1)![0])).toContain('(C₈H₁₀N₄O₂)');
    // (a charge raised after the counts, as Hill formulas here write it; hand-written formulas)
    const c = w.data().compounds[0];
    expect(compoundTitle({ ...c, formula: 'C4H12N2 2+' })).toBe('C₄H₁₂N₂²⁺');
    expect(compoundTitle({ ...c, formula: 'C2H3O2−' })).toBe('C₂H₃O₂⁻');
    expect(compoundTitle({ ...c, name: 'caffeine' })).toBe('caffeine');
  });
  it('SI Project\'s From Compound Library list shows them with subscripts, and finds them typed flat', async () => {
    document.querySelectorAll('dialog').forEach((x) => x.remove());
    const lib = addStructures(emptyLibrary(), [caffeine], '', 1).lib;
    const { p } = await openProject();
    const mode = makeMode({ library: async () => ({ now: lib }) as never });
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'compound', id: 'c-26c39a99' } };
    show(mode, tab);
    await tick(60);
    void mode.run('from-library');
    await until(() => !!document.querySelector('dialog.si-pick'));
    const d = document.querySelector<HTMLDialogElement>('dialog.si-pick')!;
    const rows = () => [...d.querySelectorAll('.si-pick-row')].map((r) => r.textContent);
    expect(rows()).toEqual(['C₈H₁₀N₄O₂C₈H₁₀N₄O₂ · MW 194.19']);
    const search = d.querySelector<HTMLInputElement>('input[type=search]')!;
    search.value = 'C8H10';
    search.dispatchEvent(new Event('input'));
    expect(rows()).toHaveLength(1);
    d.close('');
  });
});

describe('the Crystal Structure window', () => {
  it('lists each molecule\'s formula with subscripts', () => {
    document.querySelectorAll('dialog').forEach((x) => x.remove());
    // a made-up P 1 cell with two separate molecules, atoms counted by hand: dichloromethane (one C,
    // two Cl, two H; C-Cl about 1.77 Å, C-H about 1.0 Å) and a water O on its own
    const cif = `data_two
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
C1 C 0.300 0.300 0.300
Cl1 Cl 0.446 0.400 0.300
Cl2 Cl 0.154 0.400 0.300
H1 H 0.300 0.240 0.380
H2 H 0.300 0.240 0.220
O1 O 0.700 0.800 0.800
`;
    void askCrystal(null, 14.4, { pickFile: async () => null, copy: async () => {}, file: { name: 'two.cif', text: cif } });
    const names = [...document.querySelectorAll<HTMLElement>('dialog.crystal-dialog .crystal-parts label > span:not(.info-icon)')];
    const dcm = names.find((n) => n.textContent!.includes('CH2Cl2'))!;
    expect(dcm.textContent).toMatch(/^Molecule \d: CH2Cl2$/);
    expect(dcm.innerHTML).toMatch(/^Molecule \d: <span>CH<sub>2<\/sub>Cl<sub>2<\/sub><\/span>$/);
  });
});

describe('Find Structure in Files', () => {
  const files = [{ path: '/f/a.cdxml', size: 10, modified: 1000 }];
  const deps = (smiles: fileIndex.SearchDeps['smiles'], mols: string[]): fileIndex.SearchDeps => ({
    read: async () => new Uint8Array(),
    found: async () => mols.map((molblock) => ({ spot: { kind: 'drawing' as const }, atoms: [1], molblock })),
    smiles,
    contains: async (q, list) => list.map((s) => s.includes(q)),
  });

  /** A stand-in for the engine's worker: breaks on a molfile saying "breaks" while `bad`, refuses "refused". */
  const engine = () => {
    const state = { bad: true };
    const chem = new ChemClient('http://localhost/', () => {
      const w: WorkerLike = {
        onmessage: null, onerror: null, onmessageerror: null, terminate: () => {},
        postMessage: (m: unknown) => {
          const r = m as ChemRequest & { id: number; mols: { molblock: string }[] };
          const say = (x: ChemResponse) => queueMicrotask(() => w.onmessage?.({ data: x } as MessageEvent));
          if (r.type === 'init') say({ type: 'ready', ms: 1, version: 'test' });
          else if (state.bad && r.mols.some((x) => x.molblock === 'breaks')) say({ type: 'error', id: r.id, message: 'memory access out of bounds', fatal: true });
          else say({ type: 'analyze', id: r.id, ms: 0, results: r.mols.map((x) => (x.molblock === 'refused' ? { formula: '', exact: 0, mw: 0, charge: 0, smiles: '', error: 'Could not read this structure (check valences).' } : { formula: '', exact: 0, mw: 0, charge: 0, smiles: x.molblock })) });
        },
      };
      return w;
    });
    return { chem, state };
  };

  it('asks again for a structure the chemistry engine gave no answer for, and says the file was not read in full', async () => {
    const e = engine();
    const smiles = (mbs: string[]) => fileIndex.engineSmiles(mbs, (m) => e.chem.analyze(m));
    const ix = fileIndex.emptyIndex();
    const first = await fileIndex.searchFiles(files, 'CC', 'contains', ix, deps(smiles, ['CCO', 'breaks', 'refused']));
    // (the structures it did answer for are searched all the same)
    expect(first.hits.map((h) => h.structure.smiles)).toEqual(['CCO']);
    expect(first.failed.map((f) => f.path)).toEqual(['/f/a.cdxml']);
    // the program started again, its index read back: the file, unchanged, is read again
    const again = engine();
    again.state.bad = false;
    const kept = fileIndex.parseIndex(fileIndex.indexText(ix));
    const second = await fileIndex.searchFiles(files, 'breaks', 'exact', kept, deps((mbs) => fileIndex.engineSmiles(mbs, (m) => again.chem.analyze(m)), ['CCO', 'breaks', 'refused']));
    expect(second.hits).toHaveLength(1);
    expect(second.failed).toEqual([]);
    // one the engine read and refused is remembered as that, and the file is not read a third time
    expect(kept.files['/f/a.cdxml'].structures.map((s) => s.smiles)).toEqual(['CCO', 'breaks', null]);
    expect((await fileIndex.searchFiles(files, 'breaks', 'exact', kept, deps(async () => { throw new Error('not asked'); }, []))).read).toBe(0);
  });

  it('remembers a structure the engine stops on twice, and goes on saying so', async () => {
    const ix = fileIndex.emptyIndex(), read: number[] = [];
    for (let i = 0; i < 3; i++) {
      const e = engine();
      const r = await fileIndex.searchFiles(files, 'CC', 'contains', ix, deps((mbs) => fileIndex.engineSmiles(mbs, (m) => e.chem.analyze(m)), ['CCO', 'breaks']));
      expect(r.failed.map((f) => f.path)).toEqual(['/f/a.cdxml']);
      expect(r.hits).toHaveLength(1);
      read.push(r.read);
    }
    expect(read).toEqual([1, 1, 0]);
  });

  it('a structure the engine gave no answer for in a substructure search is said, not passed over', async () => {
    const d = { ...deps(async (m) => m, ['CCO', 'CCN']), contains: async (_q: string, list: string[]) => list.map((s) => (s === 'CCN' ? null : true)) };
    const r = await fileIndex.searchFiles(files, 'CC', 'contains', fileIndex.emptyIndex(), d);
    expect(r.hits.map((h) => h.structure.smiles)).toEqual(['CCO']);
    expect(r.failed.map((f) => f.path)).toEqual(['/f/a.cdxml']);
  });

  it('an engine that answers nothing leaves the file unread, with why', async () => {
    const smiles = (mbs: string[]) => fileIndex.engineSmiles(mbs, async () => { throw new Error('The chemistry engine stopped again'); });
    const r = await fileIndex.searchFiles(files, 'CC', 'exact', fileIndex.emptyIndex(), deps(smiles, ['CC']));
    expect(r.failed).toEqual([{ path: '/f/a.cdxml', why: 'The chemistry engine stopped again' }]);
  });

  it('an index from before is read again, as it may hold such a structure as one with no SMILES', () => {
    const old = JSON.stringify({ version: 7, files: { '/f/a.cdxml': { size: 10, modified: 1, read: 1, structures: [] } } });
    expect(fileIndex.parseIndex(old).files).toEqual({});
  });

  it('gives a structure on a slide the number under it, as the open deck does', async () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    deck.addSlide('blank');
    host.edit('x', () => {
      const L = host.style.bondLength;
      const a = host.addAtom(300, 200), b = host.addAtom(300 + L, 200);
      host.addBond(a.id, b.id);
      // (30 points under it, tied to nothing: within 1.4 of the slide's bond lengths, 28.8 pt, not of a page's, 14.4 pt)
      host.addCaption({ x: 300 + L / 2 - 6, y: 200 + 30, runs: [{ text: '4a', bold: true }], justify: 'left' });
    });
    const data: DeckData = { size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: deck.docOf(i), notes: s.notes })) };
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
    const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return png; } };
    const live = structures.foundInSlides(deck.slides.length, (i) => deck.docOf(i));
    expect(live.map((f) => f.label)).toEqual(['4a']);
    const bytes = await writePptx(data, opts);
    const readers = { slides: async (b: Uint8Array) => structures.slideDrawings(readPptx(b)) } as unknown as structures.FileReaders;
    expect((await structures.foundInFile(bytes, 'Talk.pptx', readers)).map((f) => f.label)).toEqual(['4a']);
  });

  it('searches Excel templates as it does workbooks, and Word and PowerPoint templates', async () => {
    const zip = new Uint8Array([0x50, 0x4b, 3, 4]);
    const readers = { sheet: async () => readSdf(`${MOL}$$$$\n`, 'set.sdf').book } as unknown as structures.FileReaders;
    for (const ext of ['xlsx', 'xlsm', 'xltx', 'xltm']) {
      expect(structures.SEARCHED_EXTENSIONS, ext).toContain(ext);
      expect((await structures.foundInFile(zip, `Yields.${ext}`, readers)).map((f) => f.spot.kind), ext).toEqual(['cell']);
    }
    // (an old binary workbook is no ZIP and isn't searched)
    expect(structures.SEARCHED_EXTENSIONS).not.toContain('xls');
  });
});
