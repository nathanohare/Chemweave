// @vitest-environment jsdom
//
// Pasting spectra one after another into a compound's Spectra list (issue #891): after a paste the
// list has the keys again, so the next Ctrl+V pastes the next spectrum; a compound written by an
// import with no spectra yet (an empty list, or no Spectra field its section requires) still has
// the list to paste into; and the chooser's guess goes 1H, 13C, then 19F for a compound with fluorine.
// The project is the made-up example in tests/fixtures/si-example; the pasted "spectra" are tiny
// made-up PDFs.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { formulaFromJson } from '../src/chem/formula';
import { toMolfile } from '../src/chem/molfile';
import { askChoice } from '../src/ui/ask';
import { infoFromCounts } from '../src/si/chem';
import { fieldKeys, valuesOf, SiProject, type Json } from '../src/si/project';
import { JournalFolder } from '../src/si/journal';
import { guessPastedType, hasFluorine } from '../src/si/spectrum-paste';
import { exampleFolder, flashes, makeMode, modalWindows, show, tabOf, tick } from './review-batch06-helpers';

// (the chooser takes its outlined guess, as Enter does; each guess is kept to be checked)
const guesses: string[] = [];
vi.mock('../src/ui/ask', async (orig) => {
  const actual = await orig<typeof import('../src/ui/ask')>();
  return {
    ...actual,
    askChoice: vi.fn(async (_t: string, _x: string, options: { value: string; primary?: boolean }[]) => {
      const v = (options.find((o) => o.primary) ?? options[0]).value;
      guesses.push(v);
      return v;
    }),
  };
});

beforeAll(modalWindows);
beforeEach(() => { flashes.length = 0; guesses.length = 0; vi.mocked(askChoice).mockClear(); });

const DATA_DIR = 'sections/s-972b3c47_synthesis-and-charac/compounds';
// (1-(4-fluorophenyl)ethan-1-ol in the example project: a fluorine compound)
const FLUORO = 'c-e2e36085';
const FLUORO_FILE = `${DATA_DIR}/c-e2e36085_1-4-fluorophen/compound.json`;

const pdf = (): { kind: 'picture'; mime: string; bytes: Uint8Array } => ({ kind: 'picture', mime: 'application/pdf', bytes: new TextEncoder().encode('%PDF-1.4 made-up spectrum') });

/** The example project with the fluorine compound's compound.json changed as an AI import might write it. */
async function openImported(edit: (data: Json) => void, over: Record<string, unknown> = {}, at: { id: string; file: string; readOnly?: boolean; structure?: string } = { id: FLUORO, file: FLUORO_FILE }) {
  const f = exampleFolder();
  const data = JSON.parse(new TextDecoder().decode(f.files.get(at.file)!)) as Json;
  edit(data);
  f.files.set(at.file, new TextEncoder().encode(JSON.stringify(data, null, 2)));
  const p = await SiProject.open(new JournalFolder(f), { readOnly: at.readOnly });
  if (at.structure !== undefined) await p.setStructure(p.compound(at.id), at.structure);
  // (the chemistry engine stood in for: the formula of 1-(4-fluorophenyl)ethan-1-ol, C8H9FO, as PubChem gives it)
  const mode = makeMode({ readClipboard: async () => pdf(), analyze: async () => ({ formula: 'C8H9FO', mw: 140.15, exact: 140.0637, labeled: false }), ...over });
  const tab = tabOf(p);
  tab.sheetState = { pick: { kind: 'compound', id: at.id } };
  show(mode, tab);
  await tick(60);
  return { f, p, mode, c: p.compound(at.id) };
}

// (1-(4-chlorophenyl)ethan-1-ol in the example project: chlorine, no fluorine)
const CHLORO = { id: 'c-1eebe878', file: `${DATA_DIR}/c-1eebe878_1-4-chlorophen/compound.json` };

const spectraList = (): HTMLElement | null => document.querySelector<HTMLElement>('.si-field[data-key="spectra"] .si-att-list');

/** Ctrl+V on what has the keys, as the browser sends it: a paste event at the focused element. */
async function ctrlV(mode: { saved(): Promise<void> }): Promise<void> {
  const at = document.activeElement ?? document.body;
  at.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true }));
  await tick(20);
  await mode.saved();
  await tick(20);
}

/** An imported compound: no spectra yet and its NMR reports still empty. */
const noSpectraYet = (data: Json): void => {
  const v = data.values as Json;
  v.spectra = [];
  for (const r of v.nmr as Json[]) r.text = '';
};

describe('pasting several spectra in a row (#891)', () => {
  it('the list has the keys again after each paste, so three Ctrl+V paste three spectra', async () => {
    const { c, mode } = await openImported(noSpectraYet);
    spectraList()!.focus();
    expect(document.activeElement).toBe(spectraList());
    await ctrlV(mode);
    // (the page was drawn again: a new list, which has the keys)
    expect(document.activeElement).toBe(spectraList());
    await ctrlV(mode);
    expect(document.activeElement).toBe(spectraList());
    await ctrlV(mode);
    expect(document.activeElement).toBe(spectraList());
    const spectra = valuesOf(c).spectra as Json[];
    expect(spectra.map((s) => s.type)).toEqual(['1H', '13C', '19F']);
    expect(guesses).toEqual(['1H', '13C', '19F']);
    expect(document.querySelectorAll('.si-field[data-key="spectra"] .si-att').length).toBe(3);
    expect(flashes.filter((m) => /^Pasted a/.test(m)).length).toBe(3);
  });

  it('a paste cancelled in the chooser leaves the list with the keys, ready for the next one', async () => {
    const { c, mode } = await openImported(noSpectraYet);
    vi.mocked(askChoice).mockImplementationOnce(async () => '');
    spectraList()!.focus();
    await ctrlV(mode);
    expect((valuesOf(c).spectra as Json[]).length).toBe(0);
    expect(document.activeElement).toBe(spectraList());
    await ctrlV(mode);
    expect((valuesOf(c).spectra as Json[]).map((s) => s.type)).toEqual(['1H']);
    expect(document.activeElement).toBe(spectraList());
  });
});

describe('a compound imported with no spectra (#891)', () => {
  it('with "spectra": [] shows the paste area, as a compound made in the app does', async () => {
    const { c, mode } = await openImported(noSpectraYet);
    const list = spectraList();
    expect(list).not.toBeNull();
    expect(list!.tabIndex).toBe(0);
    expect(list!.textContent).toMatch(/Ctrl\+V/);
    list!.focus();
    await ctrlV(mode);
    expect((valuesOf(c).spectra as Json[]).length).toBe(1);
  });

  it('without a Spectra field that its section requires, still shows the paste area, and the paste adds the field', async () => {
    const { c, p, mode } = await openImported((data) => {
      noSpectraYet(data);
      data.fields = (data.fields as Json[]).filter((e) => e.key !== 'spectra');
    });
    expect(fieldKeys(c)).not.toContain('spectra');
    const list = spectraList();
    expect(list).not.toBeNull();
    // (before Notes, as the field goes when it is added)
    const rows = [...document.querySelectorAll<HTMLElement>('.si-fields > .si-field')].map((r) => r.dataset.key);
    expect(rows.indexOf('spectra')).toBe(rows.indexOf('notes') - 1);
    // (once only, and not marked required: the page doesn't count it until it has the field)
    expect(document.querySelectorAll('.si-field[data-key="spectra"]').length).toBe(1);
    expect(document.querySelector('.si-field[data-key="spectra"] .si-req')).toBeNull();
    list!.focus();
    await ctrlV(mode);
    expect(fieldKeys(p.compound(FLUORO))).toContain('spectra');
    expect(fieldKeys(p.compound(FLUORO)).at(-1)).toBe('notes');
    expect((valuesOf(c).spectra as Json[]).map((s) => s.type)).toEqual(['1H']);
    expect(document.activeElement).toBe(spectraList());
    // (now the page's own field, required as its section has it)
    expect(document.querySelectorAll('.si-field[data-key="spectra"]').length).toBe(1);
    expect(document.querySelector('.si-field[data-key="spectra"] .si-req')).not.toBeNull();
  });

  it('a page with the Spectra field shows it once', async () => {
    await openImported(noSpectraYet);
    expect(document.querySelectorAll('.si-field[data-key="spectra"]').length).toBe(1);
  });

  it('without the field but with spectra kept from before: only the empty paste area, and the paste brings them back', async () => {
    // (the field taken off the page keeps its value, as Remove Field does; the reports keep their text)
    const { c, p, mode } = await openImported((data) => { data.fields = (data.fields as Json[]).filter((e) => e.key !== 'spectra'); });
    expect((valuesOf(c).spectra as Json[]).length).toBe(3);
    const before = p.completion(c);
    expect(document.querySelectorAll('.si-field[data-key="spectra"]').length).toBe(1);
    expect(document.querySelectorAll('.si-field[data-key="spectra"] .si-att').length).toBe(0);
    expect(document.querySelector('.si-field[data-key="spectra"] .si-req')).toBeNull();
    expect(spectraList()!.textContent).toMatch(/None yet/);
    // (the chip agrees with the page: the field it lacks isn't counted)
    expect(p.completion(c).total).toBe(before.total);
    expect(document.querySelector('.si-cpd-head .si-chip')!.textContent).toBe(`${before.filled} / ${before.total} required`);
    spectraList()!.focus();
    await ctrlV(mode);
    expect(fieldKeys(p.compound(FLUORO))).toContain('spectra');
    expect((valuesOf(c).spectra as Json[]).length).toBe(4);
    expect(document.querySelectorAll('.si-field[data-key="spectra"] .si-att').length).toBe(4);
    expect(flashes.some((m) => /The 3 spectra kept from before are back on the page too\./.test(m))).toBe(true);
    expect(p.completion(c).total).toBe(before.total + 1);
  });

  it('a project open read-only shows no paste area on a page without the field', async () => {
    await openImported((data) => { noSpectraYet(data); data.fields = (data.fields as Json[]).filter((e) => e.key !== 'spectra'); }, {}, { id: FLUORO, file: FLUORO_FILE, readOnly: true });
    expect(document.querySelector('.si-field[data-key="spectra"]')).toBeNull();
  });

  it('without a Spectra field its section does not require, shows none', async () => {
    const f = exampleFolder();
    const secFile = 'sections/s-972b3c47_synthesis-and-charac/section.json';
    const sec = JSON.parse(new TextDecoder().decode(f.files.get(secFile)!)) as Json;
    sec.default_fields = (sec.default_fields as Json[]).filter((e) => e.key !== 'spectra');
    f.files.set(secFile, new TextEncoder().encode(JSON.stringify(sec)));
    const data = JSON.parse(new TextDecoder().decode(f.files.get(FLUORO_FILE)!)) as Json;
    data.fields = (data.fields as Json[]).filter((e) => e.key !== 'spectra');
    f.files.set(FLUORO_FILE, new TextEncoder().encode(JSON.stringify(data)));
    const p = await SiProject.open(new JournalFolder(f));
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'compound', id: FLUORO } };
    show(mode, tab);
    await tick(60);
    expect(spectraList()).toBeNull();
  });
});

describe('the guessed type with empty NMR reports', () => {
  const compound = (values: Record<string, unknown>) => ({ id: 'c', folder: 'c', sectionId: 's', data: { values } }) as never;
  const empty = [{ nucleus: '1H', text: '' }, { nucleus: '13C', text: '' }];

  it('goes 1H, 13C, then Other (no fluorine) or 19F (fluorine, or a 19F report)', () => {
    expect(guessPastedType(compound({ nmr: empty, spectra: [] }))).toBe('1H');
    expect(guessPastedType(compound({ nmr: empty, spectra: [{ type: '1H' }] }))).toBe('13C');
    expect(guessPastedType(compound({ nmr: empty, spectra: [{ type: '1H' }, { type: '13C' }] }))).toBe('Other');
    expect(guessPastedType(compound({ nmr: empty, spectra: [{ type: '1H' }, { type: '13C' }] }), true)).toBe('19F');
    expect(guessPastedType(compound({ nmr: [...empty, { nucleus: '19F', text: '' }], spectra: [{ type: '1H' }, { type: '13C' }] }))).toBe('19F');
    expect(guessPastedType(compound({ nmr: empty, spectra: [{ type: '1H' }, { type: '13C' }, { type: '19F' }] }), true)).toBe('Other');
    // (no NMR field at all, as an import may write)
    expect(guessPastedType(compound({ spectra: [{ type: '1H' }] }))).toBe('13C');
  });

  it('keeps the peak reports first when they have text', () => {
    const reports = [{ nucleus: '1H', text: 'δ 7.26 (s, 1H)' }, { nucleus: '13C', text: 'δ 128.4' }];
    expect(guessPastedType(compound({ nmr: reports, spectra: [{ type: '1H' }] }), true)).toBe('13C');
    expect(guessPastedType(compound({ nmr: reports, spectra: [{ type: '1H' }, { type: '13C' }] }), true)).toBe('19F');
    expect(guessPastedType(compound({ nmr: reports, spectra: [{ type: '1H' }, { type: '13C' }] }))).toBe('Other');
  });
});

describe('the guess for a compound with fluorine whose 1H report is typed (#891)', () => {
  const compound = (values: Record<string, unknown>) => ({ id: 'c', folder: 'c', sectionId: 's', data: { values } }) as never;
  // (a made-up 1H report typed in, the 13C one still empty)
  const reports = [{ nucleus: '1H', text: 'δ 7.30 (m, 2H)' }, { nucleus: '13C', text: '' }];

  it('still goes 13C before 19F, and 19F after it', () => {
    expect(guessPastedType(compound({ nmr: reports, spectra: [] }), true)).toBe('1H');
    expect(guessPastedType(compound({ nmr: reports, spectra: [{ type: '1H' }] }), true)).toBe('13C');
    expect(guessPastedType(compound({ nmr: reports, spectra: [{ type: '1H' }, { type: '13C' }] }), true)).toBe('19F');
    expect(guessPastedType(compound({ nmr: reports, spectra: [{ type: '1H' }, { type: '13C' }] }))).toBe('Other');
    // (never 1H or 13C skipped for a report of another nucleus with text)
    expect(guessPastedType(compound({ nmr: [{ nucleus: '31P', text: 'δ 25.1' }], spectra: [] }))).toBe('1H');
    expect(guessPastedType(compound({ nmr: [{ nucleus: '31P', text: 'δ 25.1' }], spectra: [{ type: '1H' }, { type: '13C' }] }))).toBe('31P');
  });

  it('reads fluorine from the formula, never from Fe or another element starting with F', () => {
    // (formulas as PubChem gives them: 1-(4-fluorophenyl)ethan-1-ol C8H9FO, trifluoroacetic acid C2HF3O2,
    // ferrocene C10H10Fe, 1-(4-chlorophenyl)ethan-1-ol C8H9ClO)
    expect(hasFluorine('C8H9FO')).toBe(true);
    expect(hasFluorine('C2HF3O2')).toBe(true);
    expect(hasFluorine('C10H10Fe')).toBe(false);
    expect(hasFluorine('C8H9ClO')).toBe(false);
    // an ¹⁸F label is another nucleus (no ¹⁹F spectrum); [19F] and natural F are ¹⁹F (coordinators #651)
    expect(hasFluorine('C6H5[18F]')).toBe(false);
    expect(hasFluorine('C6H5[19F]')).toBe(true);
    expect(hasFluorine('C6H4F[18F]')).toBe(true);
    expect(hasFluorine('')).toBe(false);
  });

  it('on a chlorine compound pasted three times goes 1H, 13C, then Other', async () => {
    // (the chemistry engine stood in for: C8H9ClO, 1-(4-chlorophenyl)ethan-1-ol, as PubChem gives it)
    const { c, mode } = await openImported(noSpectraYet, { analyze: async () => ({ formula: 'C8H9ClO', mw: 156.61, exact: 156.0342, labeled: false }) }, CHLORO);
    spectraList()!.focus();
    for (let i = 0; i < 3; i++) await ctrlV(mode);
    expect(guesses).toEqual(['1H', '13C', 'Other']);
    expect((valuesOf(c).spectra as Json[]).map((s) => s.type)).toEqual(['1H', '13C', 'Other']);
  });

  it.each([[18, 'Other'], [19, '19F']] as const)('uses the drawn isotope for fluorine-%i when pasting a spectrum', async (isotope, guess) => {
    // Fluoromethane (CH3F): NIST Chemistry WebBook, SRD 69. Fluorine-18 and fluorine-19:
    // NUBASE2020, Chinese Physics C 45 (2021), 030001.
    const doc = new Doc();
    const molblock = doc.edit('Build', () => {
      const carbon = doc.addAtom(0, 0, 6);
      const fluorine = doc.addAtom(20, 0, 9, { isotope });
      doc.addBond(carbon.id, fluorine.id, 1);
      return toMolfile(doc, doc.atoms.keys()).molblock;
    });
    const quick = formulaFromJson(JSON.stringify({ molecules: [{ atoms: [{ z: 6, impHs: 3 }, { z: 9, isotope }] }] }));
    const info = infoFromCounts(new Map([['C', 1], ['H', 3], [`${isotope}F`, 1]]));
    const facts = { info, generic: [], pieces: [], uniqueCarbons: 1, hTotal: 3, hExch: 0 };
    const { c, mode } = await openImported((data) => {
      const v = data.values as Json;
      v.nmr = [];
      v.spectra = [];
    }, {
      analyze: async () => ({ ...quick, mw: info.mw, exact: info.exact }),
      siFacts: async (mols: string[]) => mols.map((mol) => mol.trimEnd() === molblock.trimEnd() ? facts : null),
    }, { id: FLUORO, file: FLUORO_FILE, structure: molblock });
    spectraList()!.focus();
    for (let i = 0; i < 3; i++) await ctrlV(mode);
    expect(guesses).toEqual(['1H', '13C', guess]);
    expect((valuesOf(c).spectra as Json[]).map((s) => s.type)).toEqual(['1H', '13C', guess]);
  });
});

describe('the keys after a paste (#891)', () => {
  it('stay in a text box clicked after the chooser closed', async () => {
    const { c, mode } = await openImported(noSpectraYet);
    spectraList()!.focus();
    // (jsdom can't focus a contenteditable box, as a browser can: a tabindex lets it)
    const notes = (): HTMLElement => document.querySelector<HTMLElement>('.si-field[data-key="notes"] .si-rich')!;
    vi.mocked(askChoice).mockImplementationOnce(async () => {
      // (the person clicks the Notes box as the chooser closes)
      queueMicrotask(() => { notes().tabIndex = -1; notes().focus(); });
      return '1H';
    });
    await ctrlV(mode);
    expect((valuesOf(c).spectra as Json[]).length).toBe(1);
    expect(document.activeElement).not.toBe(spectraList());
    // (the page drawn again took the old box away; the list didn't take the keys)
    expect(document.activeElement?.classList.contains('si-att-list')).toBe(false);
  });

  it('come back to the list when the chemistry engine gets ready and the page is drawn again', async () => {
    const { mode } = await openImported(noSpectraYet);
    spectraList()!.focus();
    const old = spectraList();
    (mode as unknown as { factsFailed: Set<string> }).factsFailed.add('a structure the engine could not read yet');
    mode.engineReady();
    expect(spectraList()).not.toBe(old);
    expect(document.activeElement).toBe(spectraList());
  });
});
