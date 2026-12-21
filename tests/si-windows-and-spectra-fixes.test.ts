// @vitest-environment jsdom
// SI Project's Spectra pages, sections, lists and windows: what is typed is kept, what they show
// is what is saved, and Import SI's pages agree with one another.
import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, valuesOf, type Json, type SiCompound, type SiSection } from '../src/si/project';
import { JournalFolder } from '../src/si/journal';
import { effective, sectionDefaults, spectrumItems } from '../src/si/spectra';
import { idTableBody } from '../src/ui/si-dash-dialogs';
import { SiFigureEditor } from '../src/ui/si-figure';
import { askImport, importSummary } from '../src/ui/si-import-dialog';
import { SiManuscriptPage, newManuscriptState } from '../src/ui/si-manuscript';
import { SiMode } from '../src/ui/si-mode';
import { SiSpectraPage } from '../src/ui/si-spectra';
import { openTrash } from '../src/ui/si-trash';
import { SiXrayPage } from '../src/ui/si-xray';
import { newSpectrum } from '../src/si/si-import-spectra';
import * as I from '../src/si/si-import';
import type { ImportedSection } from '../src/si/si-import-text';
import * as Rd from '../src/si/si-import-read';
import { parseMarkup } from '../src/si/markup';

type Any = Record<string, unknown>;
// (jsdom has no modal dialogs)
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
const crystal = vi.hoisted(() => ({ ask: null as null | ((d: unknown, size: number, o: { pickFile(): Promise<unknown> }) => Promise<unknown>) }));
vi.mock('../src/ui/crystal-dialog', () => ({ askCrystal: (d: unknown, s: number, o: never) => crystal.ask!(d, s, o) }));

const lookup = vi.hoisted(() => ({ fetch: null as null | ((doi: string) => Promise<unknown>) }));
vi.mock('../src/document/references', async (orig) => {
  const m = await orig<typeof import('../src/document/references')>();
  return { ...m, fetchDoi: (doi: string) => (lookup.fetch ? lookup.fetch(doi) : m.fetchDoi(doi)) };
});

const FIXTURE = join(__dirname, 'fixtures', 'si-example');
async function openProject(): Promise<{ p: SiProject; j: JournalFolder }> {
  const f = new MemoryFolder('Example');
  const walk = (dir: string): void => {
    for (const n of readdirSync(dir)) {
      const x = join(dir, n);
      if (statSync(x).isDirectory()) walk(x);
      else if (n !== 'README.md') f.files.set(relative(FIXTURE, x).split('\\').join('/'), new Uint8Array(readFileSync(x)));
    }
  };
  walk(FIXTURE);
  const j = new JournalFolder(f);
  return { p: await SiProject.open(j), j };
}
function makeMode(flash: (m: string) => void = () => {}): SiMode & Any {
  document.body.innerHTML = '<div id="work"></div>';
  try { localStorage.setItem('si.livePreview', 'off'); } catch { /* (no storage) */ }
  const base: Any = {
    flash, contentsOf: () => null, molfileOf: () => ({ molblock: null }), pictureOf: () => '<svg></svg>',
    analyze: async () => null, smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null), sizeOf: () => null, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null,
  };
  return new SiMode(new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never) as never;
}
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
const show = (mode: SiMode, p: SiProject, pick: Json): void => mode.show({ id: 1, mode: 'si', name: p.title, si: p, sheetState: { pick } } as never);
const set = (x: HTMLInputElement | HTMLSelectElement, v: string, ...events: string[]): void => { x.value = v; for (const e of events) x.dispatchEvent(new Event(e, { bubbles: true })); };
const stored = async (p: SiProject, path: string): Promise<Json> => JSON.parse(new TextDecoder().decode(await p.folder.readBytes(path) ?? new Uint8Array())) as Json;
const png = new Uint8Array([137, 80, 78, 71]);

describe('The ID table of a project open read-only', () => {
  it('can’t be inserted into, deleted from, filled, dragged or moved', () => {
    const changed = vi.fn();
    const t = idTableBody([{ title: '', ids: ['1a', '1b', '1c'], who: ['A', 'B', 'C'], warn: () => '' }], { readOnly: true, onChange: changed, pattern: async () => ({ ids: ['9'] }) });
    document.body.replaceChildren(t.el);
    // (as the page locks it)
    const inputs = [...t.el.querySelectorAll('input')];
    for (const x of inputs) x.readOnly = true;
    inputs[0].focus();
    inputs[0].dispatchEvent(new Event('focus'));
    const buttons = [...t.el.querySelectorAll<HTMLButtonElement>('button')];
    expect(buttons.map((b) => b.disabled)).toEqual([true, true, true]);
    expect(buttons[0].title).toContain('read-only');
    inputs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }));
    const grip = t.el.querySelector('.si-idgrip')!;
    grip.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true, cancelable: true }));
    grip.dispatchEvent(new MouseEvent('pointermove', { clientY: 500 }));
    grip.dispatchEvent(new MouseEvent('pointerup', { clientY: 500 }));
    expect(t.read()).toEqual([['1a', '1b', '1c']]);
  });
  it('nor when the project became read-only while the page was open', () => {
    const changed = vi.fn();
    let locked = false;
    const t = idTableBody([{ title: '', ids: ['1a', '1b'], who: ['A', 'B'], warn: () => '' }], { get readOnly() { return locked; }, onChange: changed });
    document.body.replaceChildren(t.el);
    locked = true;
    const inputs = [...t.el.querySelectorAll('input')];
    inputs[0].focus();
    const [, del] = [...t.el.querySelectorAll<HTMLButtonElement>('button')];
    expect(del.disabled).toBe(true);
    del.disabled = false;
    del.click();
    inputs.at(-1)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(t.el.querySelectorAll('input').length).toBe(inputs.length);
    expect(t.read()).toEqual([['1a', '1b']]);
  });
});

describe('A figure’s label saved after the person went on to a table', () => {
  it('leaves the ribbon to the table', async () => {
    const chosen = vi.fn();
    let on = false;
    const e = Object.create(SiFigureEditor.prototype) as Any;
    for (const k of ['entry', 'state']) Object.defineProperty(e, k, { value: {} });
    Object.assign(e, { id: 'f-1', pending: Promise.resolve(), paint: () => {}, host: { flash: () => {}, chosen, isChosen: () => on, project: { readOnly: false, setFigureEntry: async (_s: unknown, _i: string, f: (x: Json) => Json) => f({}) }, section: {} } });
    const save = (e.saveNow as (c: Json) => Promise<boolean>).bind(e);
    expect(await save({ label: 'Figure S9' })).toBe(true);
    expect(chosen).not.toHaveBeenCalled();
    on = true;
    await save({ label: 'Figure S9' });
    expect(chosen).toHaveBeenCalledTimes(1);
  });
});

describe('Remove Manuscript File', () => {
  it('that fails doesn’t say the file is in the Trash', async () => {
    const { p } = await openProject();
    await p.folder.writeBytes('manuscript/Example.docx', png);
    const flashes: string[] = [];
    const page = new SiManuscriptPage({
      project: p, flash: (t: string) => { flashes.push(t); }, pickFiles: async () => [], openDocuments: () => [], smiles: async () => null, facts: async (m: string[]) => m.map(() => null), openAt: () => {}, resultChanged: () => {},
      act: async (_l: string, f: () => Promise<unknown>) => { try { await f(); } catch { flashes.push('It is open in another program.'); } },
    } as never, Object.assign(newManuscriptState(), { file: 'Example.docx' }));
    await tick(300);
    const move = vi.spyOn(p.folder, 'move').mockRejectedValue(new Error('locked'));
    flashes.length = 0;
    await page.command('ms-remove');
    expect(flashes).toEqual(['It is open in another program.']);
    move.mockRestore();
    await page.command('ms-remove');
    expect(flashes.at(-1)).toContain('Moved Example.docx to Trash');
  });
});

describe('The Trash window', () => {
  it('scrolls the item picked with the arrow keys into view', async () => {
    const { p } = await openProject();
    for (const c of p.compounds.slice(0, 2)) await p.deleteCompound(c.id);
    const seen: string[] = [];
    const was = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: HTMLElement) { seen.push(this.dataset.id ?? ''); };
    try {
      await openTrash(p, () => {});
      seen.length = 0;
      const list = document.querySelector<HTMLElement>('.si-trash-row')!.parentElement!;
      list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
      expect(seen).toEqual([document.querySelector<HTMLElement>('.si-trash-row.on')!.dataset.id]);
    } finally { Element.prototype.scrollIntoView = was; document.querySelector('dialog')?.remove(); }
  });
});

describe('Another CIF chosen in the crystal structure window', () => {
  async function xray(): Promise<{ p: SiProject; j: JournalFolder; s: SiSection; page: SiXrayPage }> {
    // two carbon atoms 1.54 Å apart (the C–C single bond of ethane: CRC Handbook of Chemistry and
    // Physics, Bond Lengths in Organic Compounds) in a 10 Å cubic P1 cell
    const cif = (name: string): string => `data_${name}\n_cell_length_a 10\n_cell_length_b 10\n_cell_length_c 10\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\nloop_\n_space_group_symop_operation_xyz\n'x,y,z'\nloop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\nC1 C 0.5 0.5 0.5\nC2 C 0.654 0.5 0.5\n`;
    const { p, j } = await openProject();
    const s: SiSection = await p.addSection('xray', 'X-ray');
    await p.folder.writeText(`${s.folder}/x.cif`, cif('x'));
    s.data.file = 'x.cif';
    await p.saveSection(s);
    j.settle();
    const page = new SiXrayPage({
      project: p, section: s, flash: () => {}, pickFiles: async () => [{ name: 'y.cif', bytes: new TextEncoder().encode(cif('y')) }], label: (r) => r, mentionable: () => [], compounds: () => [], idOf: () => '??', redraw: () => {}, copyRich: async () => {},
      change: (f, label = 'Edit') => j.step(label, f),
    });
    document.body.replaceChildren(page.el);
    await vi.waitFor(() => expect((page as unknown as Any).drawn).toBeTruthy(), { timeout: 3000 });
    return { p, j, s, page };
  }

  it('is one step of Undo, with its view', async () => {
    const { p, j, s, page } = await xray();
    crystal.ask = async (d, _size, o) => { await o.pickFile(); const c = (d as { crystal: Json }).crystal; return { ...(d as Json), crystal: { ...c, name: 'y' } }; };
    await (page as unknown as { edit(): Promise<void> }).edit();
    j.settle();
    expect(s.data.file).toBe('y.cif');
    expect(Object.keys(s.data.view as Json).length).toBeGreaterThan(0);
    await j.undo();
    const back = await stored(p, `${s.folder}/section.json`);
    expect(back.file).toBe('x.cif');
  });
  it('and one chosen with Choose CIF is a named step too', async () => {
    const { j, s, page } = await xray();
    await (page as unknown as { chooseCif(): Promise<void> }).chooseCif();
    expect(s.data.file).toBe('y.cif');
    expect(j.history(false)).toBe('Choose CIF');
  });
});

// ---------------------------------------------------------------- spectra

describe('A spectrum’s settings on the Spectra page', () => {
  async function page(): Promise<{ p: SiProject; c: SiCompound; x: SiSpectraPage; item: Json }> {
    const { p } = await openProject();
    const c = p.compounds.find((k) => spectrumItems(k).length)!;
    const x = new SiSpectraPage({
      project: p, compound: c, section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      pdfPages: async () => [{ src: 'data:image/png;base64,AAAA', w: 792, h: 612 }], contentBox: async () => null, inkMap: async () => null,
      act: async (g: () => Promise<unknown>) => { await tick(5); await g(); }, chosen: () => {}, openSection: () => {}, openData: () => {},
    } as never);
    document.body.replaceChildren(x.el);
    await vi.waitFor(() => expect(x.el.querySelector('[data-key="id_size"], .si-spectra-settings input')).toBeTruthy(), { timeout: 3000 });
    return { p, c, x, item: x.current!.item };
  }
  /** A control by its label. */
  const control = (x: SiSpectraPage, label: string): HTMLInputElement => [...x.el.querySelectorAll('.si-spectra-settings label')].find((l) => l.querySelector('.si-plabel')?.textContent === label)!.querySelector('input, select')!;

  it('keep the keys, and what is typed in the next box, when one is saved', async () => {
    const { x, item, p } = await page();
    set(control(x, 'ID size'), '14', 'change');
    const header = control(x, 'Header');
    header.focus();
    header.value = 'My header';
    await tick(60);
    const now = control(x, 'Header');
    expect(document.activeElement).toBe(now);
    expect(now.value).toBe('My header');
    // (saved when it is left, though the browser saw no typing in the new box)
    now.blur();
    await tick(60);
    expect(item.title).toBe('My header');
    expect(effective(sectionDefaults(null, p.settings), item, '1').id_size).toBe(14);
  });
  it('a header still being typed is saved by commit (Save, and closing the window)', async () => {
    const { p, c, x } = await page();
    const m = Object.create(SiMode.prototype) as SiMode & Any;
    Object.defineProperty(m, 'project', { value: null });
    Object.assign(m, { flushers: [], boxes: [], tables: [], figures: [], front: null, spectraPage: x, preview: null });
    const caption = x.el.querySelectorAll<HTMLInputElement>('.si-spectra-text input')[1];
    caption.focus();
    caption.value = 'My caption';
    await m.commitAll();
    await tick(60);
    expect(JSON.stringify(await stored(p, `${c.folder}/compound.json`))).toContain('My caption');
  });
  it('the space at the end of a header being typed stays in the box when a save draws it again', async () => {
    const { x, item } = await page();
    const header = control(x, 'Header');
    header.focus();
    header.value = 'Spectrum of ';
    x.commit();
    await tick(60);
    expect(item.title).toBe('Spectrum of');
    expect(control(x, 'Header').value).toBe('Spectrum of ');
  });
  it('a number cleared to type another is not reset by Save or by another window chosen', async () => {
    const { x, item } = await page();
    set(control(x, 'Structure'), '150', 'change');
    await tick(60);
    const box = control(x, 'Structure');
    box.focus();
    box.value = '';
    x.commit();
    // (the browser says blur when the window loses the keys, with the box still its active element)
    box.dispatchEvent(new Event('blur'));
    await tick(60);
    expect(JSON.stringify(item)).toContain('struct_scale');
  });
  it('a number that can’t be read leaves the setting as it was', async () => {
    const { x, item } = await page();
    set(control(x, 'Structure'), '150', 'change');
    await tick(60);
    const box = control(x, 'Structure');
    Object.defineProperty(box, 'validity', { value: { badInput: true } });
    set(box, '', 'change');
    await tick(60);
    expect(JSON.stringify(item)).toContain('struct_scale');
    expect(control(x, 'Structure').value).toBe('150');
  });
  it('a spectrum chosen in the list with the keys keeps them there', async () => {
    const { x } = await page();
    const b = x.el.querySelector<HTMLButtonElement>('.si-spectra-item')!;
    b.focus();
    b.click();
    expect(document.activeElement).toBe(x.el.querySelector('.si-spectra-item.on'));
  });
  it('an emptied number follows the section again, not the smallest value', async () => {
    const { x, item } = await page();
    const before = control(x, 'Structure').value;
    set(control(x, 'Structure'), '150', 'change');
    await tick(60);
    expect(JSON.stringify(item)).toContain('struct_scale');
    set(control(x, 'Structure'), '', 'change');
    await tick(60);
    expect(JSON.stringify(item)).not.toContain('struct_scale');
    expect(control(x, 'Structure').value).toBe(before);
  });
});

describe('A spectrum’s type changed in the Spectra field', () => {
  it('lists the spectra in the order they print now', async () => {
    const { p } = await openProject();
    const c = p.compounds[0];
    await p.setValue(c, 'spectra', [{ file: 'h.pdf', type: '1H' }, { file: 'c.pdf', type: '13C' }]);
    delete c.data.spectra_order;
    const m = makeMode();
    show(m, p, { kind: 'compound', id: c.id });
    await tick(50);
    const names = (): string[] => [...document.querySelectorAll('.si-att-name')].map((x) => x.textContent ?? '').filter((x) => /^[hc]\.pdf$/.test(x));
    expect(names()).toEqual(['h.pdf', 'c.pdf']);
    const type = document.querySelector<HTMLSelectElement>('select[aria-label^="h.pdf"]')!;
    set(type, 'IR', 'change');
    await m.saved();
    expect((valuesOf(c).spectra as Json[]).find((x) => x.file === 'h.pdf')!.type).toBe('IR');
    expect(names()).toEqual(['c.pdf', 'h.pdf']);
  });
});

// ---------------------------------------------------------------- Import SI

describe('Import SI’s window', () => {
  const read = { file_name: 'si.pdf', kind: 'pdf', paras: [], pages: 1, spectrum_pages: [], notes: [], error: '', stopped: false } as never;
  const para = (t: string): Rd.Para => ({ ...Rd.newPara(Rd.mergeRuns(parseMarkup(t)[0]?.runs ?? [])) });
  const label = (d: Element, t: string): HTMLButtonElement => [...d.querySelectorAll<HTMLButtonElement>('.si-imp-label')].find((b) => b.textContent!.includes(t))!;
  const open = (plan: I.ImportPlan, host: Any = {}): { d: Element; done: () => Promise<unknown> } => {
    const asked = askImport(plan, read, { pictureOf: () => null, analyze: async () => null, dataSections: [], canMakeProject: false, ...host } as never);
    const d = [...document.querySelectorAll('dialog.si-import')].at(-1)!;
    return { d, done: () => { [...d.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Cancel')!.click(); return asked; } };
  };
  const ref = (number: string, doi = '') => ({ number, text: `Reference ${number}`, ref: { id: `r${number}`, type: 'article', authors: [], title: '', journal: '', year: '', volume: '', issue: '', pages: '', doi, url: '', publisher: '', note: '' }, keep: true, looked_up: '' });

  it('a DOI typed in the references can be looked up', async () => {
    const plan = I.newPlan();
    plan.references = [ref('1'), { ...ref('2', '10.1000/old'), looked_up: 'done' }] as never;
    const { d, done } = open(plan);
    label(d, 'References').click();
    const look = [...d.querySelectorAll<HTMLButtonElement>('button')].find((b) => /Look Up/.test(b.textContent ?? ''))!;
    expect(look.textContent).toContain('1 DOI ');
    const dois = [...d.querySelectorAll<HTMLInputElement>('.si-imp-refs input[aria-label="DOI"]')];
    set(dois[0], '10.1000/one', 'input');
    expect(look.textContent).toContain('2 DOIs');
    expect(look.disabled).toBe(false);
    set(dois[1], '10.1000/two', 'input');
    expect((plan.references[1] as unknown as { looked_up: string }).looked_up).toBe('');
    await done();
  });

  const section = (key: string, name: string): ImportedSection => ({ key, kind: 'text', name, heading: name, parent: '', text: 'Text.', figures: new Map(), compounds: [], gps: [], keep: true, note: '' });

  it('a section renamed on the Sections page has its new name on its own page', async () => {
    const plan = I.newPlan();
    plan.sections = [section('x1', 'General')];
    const { d, done } = open(plan);
    label(d, 'General').click();
    label(d, 'Sections').click();
    set(d.querySelector<HTMLInputElement>('.si-imp-made-row input[aria-label="Section name"]')!, 'General Methods', 'input', 'change');
    label(d, 'General Methods').click();
    expect(d.querySelector<HTMLInputElement>('.si-imp-form input[aria-label="Name"]')!.value).toBe('General Methods');
    await done();
  });

  it('a spectrum given to a compound has left the page of those not matched', async () => {
    const plan = I.newPlan();
    plan.compounds = [{ ...I.newCompound('2'), name: 'Phenol' }] as never;
    plan.spectra = [newSpectrum('pdf', png, '1H', { ext: '.png' })];
    const { d, done } = open(plan);
    label(d, 'Spectra not matched').click();
    const which = d.querySelector<HTMLSelectElement>('.si-imp-side select[aria-label="Compound"]')!;
    set(which, '0', 'change');
    label(d, 'Phenol').click();
    label(d, 'Spectra not matched').click();
    expect(d.querySelector('.si-imp-page')!.textContent).toContain('Every spectrum has its compound');
    await done();
  });

  it('counts the structures of the compounds it made and of those that had none, not of those with their own', () => {
    const plan = I.newPlan();
    plan.compounds = [{ ...I.newCompound('2') }, { ...I.newCompound('3'), structure: 'mol' }, { ...I.newCompound('4') }, { ...I.newCompound('5'), structure: 'mol' }, { ...I.newCompound('6') }] as never;
    const result = { section_id: '', created: ['c-4'], merged: { 2: ['structure'], 3: ['structure'], 5: [], 6: [] }, merged_structures: { drawn: ['5'], picture: [], none: ['6'] }, gps: [], notes: [], spectra: 0, sections: [], general: false, references: 0, references_known: 0, figures: 0, tables: 0, cover: [] };
    const said = importSummary(result, plan).join('\n');
    // (4 was made without one; 5 got one, 6 still has none; 2 and 3 have their own)
    expect(said).toContain('1 of 3 compound(s) got their structure');
    expect(said).toContain('2 have no structure yet');
  });

  const releveled = (): I.ImportPlan => {
    // (textbook statements and an invented reference list)
    const lines = ['**General Information**', 'All reactions were run under nitrogen in dry glassware unless stated otherwise in the text below.', '**Kinetic Studies**', 'The rate was measured at five temperatures and the results are plotted below for each of them.', '**References**', '(1) Researcher, A. Example J. 2001, 1, 1.', '**Books**', '(2) Researcher, B. Example J. 2002, 2, 2.'];
    return I.analyse(lines.map(para));
  };
  const setLevel = (d: Element, text: string, level: string): void => { label(d, 'Sections').click(); set(d.querySelector<HTMLSelectElement>(`select[aria-label="Level of ${text}"]`)!, level, 'change'); };

  it('lists the references again after a heading in them is set to Not a heading', async () => {
    const plan = releveled();
    const { d, done } = open(plan);
    const before = plan.references.length;
    label(d, 'References (').click();
    setLevel(d, 'Books', '0');
    await tick(20);
    expect(plan.references.length).toBeGreaterThan(before);
    expect(label(d, 'References (').textContent).toBe(`References (${plan.references.length})`);
    label(d, 'References (').click();
    expect(d.querySelectorAll('.si-imp-refs tr').length).toBe(plan.references.length + 1);
    await done();
  });

  it('has no references once their heading is set to Not a heading (they are in the text then)', async () => {
    const plan = releveled();
    const { d, done } = open(plan);
    setLevel(d, 'References', '0');
    await tick(20);
    expect(plan.references).toEqual([]);
    expect(label(d, 'References (').parentElement!.style.display).toBe('none');
    expect(d.querySelector('.si-imp-intro')!.textContent).not.toContain('reference');
    await done();
  });

  it('a compound renamed on its page has the new name on the other pages', async () => {
    const plan = I.newPlan();
    plan.compounds = [{ ...I.newCompound('2'), name: 'Phenol' }] as never;
    plan.spectra = [newSpectrum('pdf', png, '1H', { ext: '.png' })];
    const { d, done } = open(plan);
    label(d, 'Spectra not matched').click();
    label(d, 'Phenol').click();
    set(d.querySelector<HTMLInputElement>('.si-imp-form input[aria-label="Name"]')!, 'Anisole', 'input', 'change');
    label(d, 'Spectra not matched').click();
    expect(d.querySelector('.si-imp-side select[aria-label="Compound"]')!.textContent).toContain('Anisole');
    await done();
  });

  it('a DOI changed while it was being looked up doesn’t get the other paper’s record', async () => {
    const plan = I.newPlan();
    plan.references = [ref('1', '10.1000/one')] as never;
    const { d, done } = open(plan);
    label(d, 'References').click();
    let reply = (_: unknown): void => {};
    lookup.fetch = () => new Promise((r) => { reply = r; });
    [...d.querySelectorAll<HTMLButtonElement>('button')].find((b) => /Look Up/.test(b.textContent ?? ''))!.click();
    set(d.querySelector<HTMLInputElement>('.si-imp-refs input[aria-label="DOI"]')!, '10.1000/two', 'input');
    reply({ ...ref('1', '10.1000/one').ref, title: 'Paper one' });
    await tick(10);
    lookup.fetch = null;
    const got = plan.references[0] as unknown as { ref: Json; looked_up: string };
    expect([got.ref.doi, got.ref.title, got.looked_up]).toEqual(['10.1000/two', '', '']);
    await done();
  });

  it('keeps a section renamed while the figures are cut out again, and shows it as it is now', async () => {
    const plan = releveled();
    let go = (): void => {};
    const { d, done } = open(plan, { afterOutline: () => new Promise<void>((r) => { go = r; }) });
    setLevel(d, 'Books', '0');
    await tick(20);
    label(d, 'Kinetic Studies').click();
    set(d.querySelector<HTMLInputElement>('.si-imp-form input[aria-label="Name"]')!, 'Rates', 'input', 'change');
    go();
    await tick(20);
    expect((plan.sections as ImportedSection[]).map((s) => s.name)).toContain('Rates');
    expect(label(d, 'Rates')).toBeTruthy();
    // (a section on screen when the outline changes is shown as it is after it)
    await done();
  });
});
