// @vitest-environment jsdom
//
// Pasting spectra one after another into a compound's Spectra list (issue #891): after a paste the
// list has the keys again, so the next Ctrl+V pastes the next spectrum; a compound written by an
// import with no spectra yet (an empty list, or no Spectra field its section requires) still has
// the list to paste into; and the chooser's guess goes 1H, 13C, then 19F for a compound with fluorine.
// The project is the made-up example in tests/fixtures/si-example; the pasted "spectra" are tiny
// made-up PDFs.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { askChoice } from '../src/ui/ask';
import { fieldKeys, valuesOf, SiProject, type Json } from '../src/si/project';
import { JournalFolder } from '../src/si/journal';
import { guessPastedType } from '../src/si/spectrum-paste';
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
async function openImported(edit: (data: Json) => void, over: Record<string, unknown> = {}) {
  const f = exampleFolder();
  const data = JSON.parse(new TextDecoder().decode(f.files.get(FLUORO_FILE)!)) as Json;
  edit(data);
  f.files.set(FLUORO_FILE, new TextEncoder().encode(JSON.stringify(data, null, 2)));
  const p = await SiProject.open(new JournalFolder(f));
  // (the chemistry engine stood in for: the formula of 1-(4-fluorophenyl)ethan-1-ol, C8H9FO, as PubChem gives it)
  const mode = makeMode({ readClipboard: async () => pdf(), analyze: async () => ({ formula: 'C8H9FO', mw: 140.15, exact: 140.0637 }), ...over });
  const tab = tabOf(p);
  tab.sheetState = { pick: { kind: 'compound', id: FLUORO } };
  show(mode, tab);
  await tick(60);
  return { f, p, mode, c: p.compound(FLUORO) };
}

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
    list!.focus();
    await ctrlV(mode);
    expect(fieldKeys(p.compound(FLUORO))).toContain('spectra');
    expect(fieldKeys(p.compound(FLUORO)).at(-1)).toBe('notes');
    expect((valuesOf(c).spectra as Json[]).map((s) => s.type)).toEqual(['1H']);
    expect(document.activeElement).toBe(spectraList());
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
