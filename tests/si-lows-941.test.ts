// @vitest-environment jsdom
//
// SI Project small fixes (batch 941): what the SI tab's pages show and save. The project is the
// hand-written fixture (tests/fixtures/si-example); its compounds are textbook ones.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { flashes, makeMode, modalWindows, openProject, show, tabOf, tick, type FakeTab } from './review-batch06-helpers';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, type Json, type SiSection } from '../src/si/project';
import type { JournalFolder } from '../src/si/journal';
import type { SiMode } from '../src/ui/si-mode';
import { dashboardGrid } from '../src/ui/si-dashboard';
import { SiFigureEditor } from '../src/ui/si-figure';
import { SiAttachmentPage } from '../src/ui/si-attachment';
import { SiXrayPage } from '../src/ui/si-xray';
import { SiRichBox } from '../src/ui/si-rich';
import { siSettingsWindow } from '../src/ui/si-settings';
import { impurityRowFrom, projectImpurityTable } from '../src/si/nmr';

type AskHook = (title: string, fields: { name: string; value: string; options?: { value: string }[] }[], opts: { body?: HTMLElement }) => Promise<Record<string, string> | null>;
let askHook: AskHook | null = null;
vi.mock('../src/ui/ask', async (orig) => {
  const actual = await orig<typeof import('../src/ui/ask')>();
  return { ...actual, ask: vi.fn(async (title: string, fields: never, opts: never) => (askHook ? askHook(title, fields, opts) : actual.ask(title, fields, opts))),
    askChoice: vi.fn(async (_t: string, _x: string, options: { value: string; primary?: boolean }[]) => (options.find((o) => o.primary) ?? options[0]).value) };
});

const TEXT_SECTION = 's-c1aa3466';
const DATA_SECTION = 's-972b3c47';

beforeAll(modalWindows);
beforeEach(() => { askHook = null; flashes.length = 0; document.body.innerHTML = ''; });

async function open(pick: Json): Promise<{ p: SiProject; j: JournalFolder; mode: SiMode; tab: FakeTab }> {
  const { p, j } = await openProject();
  const mode = makeMode();
  const tab = tabOf(p);
  tab.sheetState = { pick };
  show(mode, tab);
  await tick(80);
  return { p, j, mode, tab };
}
const heading = (card: string): string => document.querySelector(`${card} h3 span`)?.textContent ?? '';
const typeLabel = (card: string, text: string): void => {
  const box = document.querySelector<HTMLInputElement>(`${card} .si-label-input`)!;
  box.value = text;
  box.dispatchEvent(new Event('change', { bubbles: true }));
};

describe('a typed label shows at once', () => {
  it('on a table: its heading takes the label typed, and the automatic one again when it is emptied', async () => {
    await open({ kind: 'section', id: TEXT_SECTION });
    const auto = heading('.si-table-card');
    typeLabel('.si-table-card', 'Table A');
    await vi.waitFor(() => expect(heading('.si-table-card')).toBe('Table A'), { timeout: 3000 });
    typeLabel('.si-table-card', '');
    await vi.waitFor(() => expect(heading('.si-table-card')).toBe(auto), { timeout: 3000 });
  });

  it('on a figure: its heading takes the label typed', async () => {
    const { p, mode, tab } = await open({ kind: 'section', id: DATA_SECTION });
    const s = p.section(TEXT_SECTION);
    await p.setFigureEntry(s, 'f-1', { file: '', caption: 'A flask' });
    await p.writeSectionText(s, `${(await p.readSectionText(s)).trimEnd()}\n!figure{f-1}`);
    tab.sheetState = { pick: { kind: 'section', id: TEXT_SECTION } };
    show(mode, null);
    show(mode, tab);
    await tick(80);
    typeLabel('.si-figure-card', 'Figure A');
    await vi.waitFor(() => expect(heading('.si-figure-card')).toBe('Figure A'), { timeout: 3000 });
  });
});

/** The example project with an X-ray structure printed under its first compound. */
async function anchoredProject(): Promise<{ p: SiProject; f: MemoryFolder; s: SiSection }> {
  const { p, f } = await openProject();
  const s = await p.addSection('xray', 'Crystal');
  Object.assign(s.data, { anchored: true, compound: p.compounds[0].id });
  await p.saveSection(s);
  await p.reload();
  return { p, f, s: p.section(s.id) };
}

describe('an X-ray structure printed under its compound', () => {
  it('can be moved to a section of its own: Move To puts it in the tree, and it stays there', async () => {
    const { p, s } = await anchoredProject();
    expect(p.top).not.toContain(s);
    askHook = async (title, fields) => (title === 'Move To' ? { to: fields[0].options!.find((o) => o.value === '')!.value } : null);
    const mode = makeMode();
    show(mode, tabOf(p));
    await tick(80);
    // (its row is under its compound's)
    const rows = [...document.querySelectorAll<HTMLElement>('.si-row')];
    const at = rows.findIndex((r) => r.textContent === 'Crystal');
    expect(rows[at - 1].dataset.sel).toContain(p.compounds[0].id);
    rows[at].click();
    await tick(50);
    await mode.run('move-to');
    await mode.saved(p);
    expect(p.top.map((x) => x.id)).toContain(s.id);
    expect(p.anchored.size).toBe(0);
    await p.reload();
    expect(p.top.map((x) => x.id)).toContain(s.id);
    expect(p.section(s.id).data.anchored).toBe(false);
  });

  it('goes under another compound when it shows that one, and into the tree when it shows none', async () => {
    const { p, s } = await anchoredProject();
    const other = p.compounds[1].id;
    s.data.compound = other;
    await p.saveSection(s);
    expect([...p.anchored]).toEqual([[other, [s]]]);
    s.data.compound = '';
    await p.saveSection(s);
    expect(p.anchored.size).toBe(0);
    expect(p.top).toContain(s);
    await p.reload();
    expect(p.top.map((x) => x.id)).toContain(s.id);
  });

  it('goes under a compound chosen after showing none, but not once it was moved to a place of its own', async () => {
    const { p, s } = await anchoredProject();
    const other = p.compounds[1].id;
    const show1 = async (id: string): Promise<void> => { s.data.compound = id; await p.saveSection(s); };
    const saved = async (): Promise<Json> => JSON.parse((await p.folder.readText(`${s.folder}/section.json`))!) as Json;
    await show1('');
    expect(p.top.filter((x) => x === s)).toEqual([s]);
    expect(p.section(s.id)).toBe(s);
    await show1(other);
    expect([...p.anchored]).toEqual([[other, [s]]]);
    expect(p.sections).not.toContain(s);
    expect(await saved()).toMatchObject({ anchored: true, compound: other });
    await show1('');
    await p.moveSection(s.id, 0, null);
    await show1(other);
    expect(p.anchored.size).toBe(0);
    expect(p.top[0]).toBe(s);
    expect((await saved()).anchored).toBe(false);
  });

  it('is under the compound that was saved, not one chosen since whose save failed', async () => {
    const { p, s } = await anchoredProject();
    const [a, b] = [p.compounds[0].id, p.compounds[1].id];
    let queue: Promise<unknown> = Promise.resolve();
    const page = new SiXrayPage({
      project: p, section: s, flash: () => {}, pickFiles: async () => [], label: (r: string) => r, mentionable: () => [],
      compounds: () => [], idOf: () => '1', redraw: () => {}, copyRich: async () => {},
      change: <T,>(f: () => Promise<T>) => { const run = queue.then(f); queue = run.catch(() => {}); return run; },
    });
    const save = (c: Json): Promise<boolean> => (page as unknown as { save(c: Json): Promise<boolean> }).save(c);
    const write = p.saveSection.bind(p);
    vi.spyOn(p, 'saveSection').mockImplementationOnce((x, d) => write(x, d)).mockRejectedValueOnce(new Error('locked'));
    expect(await Promise.all([save({ compound: b }), save({ compound: '' })])).toEqual([true, false]);
    expect(s.data.compound).toBe(b);
    expect([...p.anchored]).toEqual([[b, [s]]]);
    expect(p.top).not.toContain(s);
    expect(a).not.toBe(b);
  });

  it('shows in the Live Preview, and deleting it shows its compound', async () => {
    const { p, s } = await anchoredProject();
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'section', id: s.id } };
    show(mode, tab);
    await tick(80);
    const inner = mode as unknown as { liveTarget(): Json | null; nodeExists(n: string): boolean; pick: Json };
    expect(inner.liveTarget()).toEqual({ kind: 'whole' });
    expect(inner.nodeExists(`section:${s.id}`)).toBe(true);
    await mode.run('delete');
    await mode.saved(p);
    expect(p.anchored.size).toBe(0);
    expect(inner.pick).toEqual({ kind: 'compound', id: p.compounds[0].id });
  });

  it('keeps a comment on its printed words in the lists of flags, also after the project is opened again', async () => {
    const { p, s } = await anchoredProject();
    const anchor = await p.addFlagNote({ section: s.id }, 'Check the space group.', true);
    expect(p.allFlags().map((x) => x.anchor)).toContain(anchor);
    await p.reload();
    expect(p.allFlags().filter((x) => x.anchor === anchor).map((x) => x.flag.comment)).toEqual(['Check the space group.']);
    expect(p.openFlagsByPlace().get(`s:${s.id}`)).toHaveLength(1);
  });

  it('is named on the Warnings page, which opens its page', async () => {
    const { p, s } = await anchoredProject();
    const mode = makeMode();
    show(mode, tabOf(p));
    await tick(80);
    const place = (mode as unknown as { placeOf(w: Json): { name: string; open: (() => void) | null } }).placeOf({ check: 'xray', message: '', place: ['section', s.id], field: '' });
    expect([place.name, typeof place.open]).toEqual(['Crystal', 'function']);
  });

  it('goes under a compound chosen after showing none, also when the project was opened again between', async () => {
    const { p, s } = await anchoredProject();
    s.data.compound = '';
    await p.saveSection(s);
    await p.reload();
    const again = p.section(s.id);
    expect(p.top).toContain(again);
    again.data.compound = p.compounds[1].id;
    await p.saveSection(again);
    expect([...p.anchored]).toEqual([[p.compounds[1].id, [again]]]);
    await p.reload();
    expect([...p.anchored.values()].flat().map((x) => x.id)).toEqual([s.id]);
  });

  it('can be dragged in the tree to a place of its own, as with Move To', async () => {
    const { p, s } = await anchoredProject();
    const mode = makeMode();
    show(mode, tabOf(p));
    await tick(80);
    const place = (from: Json, to: Json, frac: number) => (mode as unknown as { dropPlace(a: Json, b: Json, f: number): { where: string; run: () => Promise<void> } | null }).dropPlace(from, to, frac);
    const me = { kind: 'section', id: s.id }, first = { kind: 'section', id: p.top[0].id };
    expect(place(first, me, 0.1)).toBeNull();
    const got = place(me, first, 0.1);
    expect(got?.where).toBe('before');
    await got!.run();
    expect(p.top[0]).toBe(s);
    expect(p.anchored.size).toBe(0);
    await p.reload();
    expect(p.top[0].id).toBe(s.id);
  });

  it('stays under its compound when the move can’t be saved', async () => {
    const { p, s } = await anchoredProject();
    vi.spyOn(p, 'saveSection').mockRejectedValueOnce(new Error('locked'));
    await expect(p.moveSection(s.id, 0, null)).rejects.toThrow('locked');
    expect(s.data.anchored).toBe(true);
    expect(p.top).not.toContain(s);
    expect([...p.anchored.values()].flat()).toContain(s);
  });

  it('Move Up and Move Down say why nothing moves', async () => {
    const { p, s } = await anchoredProject();
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'section', id: s.id } };
    show(mode, tab);
    await tick(80);
    await mode.run('move-down');
    expect(flashes.join(' ')).toMatch(/Move To/);
  });
});

describe('an Attachment section’s changes', () => {
  it('are steps of Undo with their names, each written before the next command', async () => {
    const { p, j } = await openProject();
    const sec = await p.addSection('file', 'Traces');
    const mode = makeMode({ pickFiles: async () => [{ name: 'trace.png', bytes: new Uint8Array([1, 2, 3]) }] });
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'section', id: sec.id } };
    show(mode, tab);
    await tick(80);
    const box = document.querySelector<HTMLInputElement>('.si-attach-row input')!;
    box.value = 'HPLC traces';
    box.dispatchEvent(new Event('change', { bubbles: true }));
    await mode.saved(p);
    expect(sec.data.heading).toBe('HPLC traces');
    expect(j.openStep).toBeNull();
    expect(j.history(false)).toBe('Edit');
    const page = (mode as unknown as { attachPage: SiAttachmentPage }).attachPage;
    await page.choose();
    expect(sec.data.file).toBe('trace.png');
    expect(j.history(false)).toBe('Choose File');
  });

  it('are asked for again when one was refused before it was written', async () => {
    const { p } = await openProject();
    const sec = await p.addSection('file', 'Traces');
    let refuse = true;
    const page = new SiAttachmentPage({
      project: p, section: sec, flash: () => {}, pickFiles: async () => [], pdfPages: async () => null, redraw: () => {},
      change: async <T,>(_label: string, f: () => Promise<T>) => { if (refuse) throw new Error('The project was read again.'); return f(); },
    } as never);
    await tick(20);
    const box = page.el.querySelector<HTMLInputElement>('.si-attach-row input')!;
    box.value = 'HPLC traces';
    await page.commit();
    expect(sec.data.heading ?? '').toBe('');
    refuse = false;
    await page.commit();
    expect(sec.data.heading).toBe('HPLC traces');
    page.dispose();
  });

  it('are no step of Undo when a file is refused', async () => {
    const { p, j } = await openProject();
    const sec = await p.addSection('file', 'Traces');
    await j.step('Before', () => p.renameSection(sec.id, 'HPLC'));
    const page = new SiAttachmentPage({ project: p, section: sec, flash: () => {}, pickFiles: async () => [], pdfPages: async () => null, redraw: () => {}, change: <T,>(l: string, f: () => Promise<T>) => j.step(l, f) } as never);
    await page.use('notes.txt', new Uint8Array([1]));
    expect(j.history(false)).toBe('Before');
    page.dispose();
  });

  it('shows the pages again when only the middle of a long PDF of the same name and length changed', async () => {
    let urls = 0;
    (URL as unknown as { createObjectURL: () => string }).createObjectURL = () => `blob:mid-${++urls}`;
    (URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => {};
    const { p, f } = await openProject();
    const sec = await p.addSection('file', 'Traces');
    const pdf = (mark: number): Uint8Array => { const b = new Uint8Array(100_000).fill(65); b.set(new TextEncoder().encode('%PDF-1.4'), 0); b[8193] = mark; return b; };
    await p.attachSectionFile(sec, 'big.pdf', pdf(66));
    const src = async (): Promise<string> => {
      const page = new SiAttachmentPage({
        project: p, section: sec, flash: () => {}, pickFiles: async () => [], pdfPages: async () => null, redraw: () => {},
        openPdf: async () => ({ count: 1, size: async () => ({ w: 595, h: 842 }), picture: async () => new Blob(['page']), close: () => {} }),
      } as never);
      await vi.waitFor(() => expect(page.el.querySelector('img')?.getAttribute('src')).toBeTruthy());
      const got = page.el.querySelector('img')!.getAttribute('src')!;
      page.dispose();
      return got;
    };
    const first = await src();
    expect(await src()).toBe(first);
    // (replaced in the folder by another program, a sync say, not on the page)
    f.files.set(`${sec.folder}/big.pdf`, pdf(67));
    expect(await src()).not.toBe(first);
  });
});

describe('the X-ray structure page', () => {
  it('two quick changes are written one at a time, so each is its own step of Undo', async () => {
    const { p } = await openProject();
    const s = await p.addSection('xray', 'Crystal');
    const { j } = { j: p.folder as JournalFolder };
    let queue: Promise<unknown> = Promise.resolve();
    const page = new SiXrayPage({
      project: p, section: s, flash: () => {}, pickFiles: async () => [], label: (r) => r, mentionable: () => [],
      compounds: () => [], idOf: () => '1', redraw: () => {}, copyRich: async () => {},
      change: <T,>(f: () => Promise<T>) => { const run = queue.then(() => j.step('Edit', f)); queue = run.catch(() => {}); return run; },
    });
    const save = (c: Json): Promise<boolean> => (page as unknown as { save(c: Json): Promise<boolean> }).save(c);
    await Promise.all([save({ caption: 'First' }), save({ table_caption: 'Second' }), save({ caption: 'Third' })]);
    const saved = async (): Promise<Json> => JSON.parse((await p.folder.readText(`${s.folder}/section.json`))!) as Json;
    expect(await saved()).toMatchObject({ caption: 'Third', table_caption: 'Second' });
    await j.undo();
    expect(await saved()).toMatchObject({ caption: 'First', table_caption: 'Second' });
    await j.undo();
    expect(await saved()).toMatchObject({ caption: 'First', table_caption: '' });
  });
});

describe('what the SI Project’s pages say', () => {
  it('Insert ▸ General Procedure shows the General Procedures tab with the new one', async () => {
    const { p, mode } = await open({ kind: 'section', id: DATA_SECTION });
    const had = p.generalProcedures(p.section(DATA_SECTION)).length;
    await mode.run('new-gp');
    await mode.saved(p);
    await tick(50);
    expect(document.querySelectorAll('.si-page .si-gp').length).toBe(had + 1);
  });

  it('an empty Dashboard names the command that adds a compound', async () => {
    const { p } = await openProject();
    const grid = (showSection: boolean): string => dashboardGrid({ project: p, scope: { compounds: [], defaultFields: [], view: {} } as never, rows: [], colors: {} as never, showSection, picture: () => null, open: () => {} }).textContent ?? '';
    for (const all of [true, false]) {
      expect(grid(all)).toContain('Home ▸ New Compound');
      expect(grid(all)).not.toContain('Insert ▸ Compound');
    }
  });

  it('a figure with no picture names the Picture Format tab', async () => {
    const { p } = await openProject();
    const fig = new SiFigureEditor({ project: p, section: p.section(TEXT_SECTION), flash: () => {}, chosen: () => {} } as never, 'f-1', 'Figure');
    expect(fig.el.textContent).toContain('Picture Format tab');
    fig.dispose();
  });

  it('the Removed fields’ help names the Apply Section Fields button', () => {
    const src = readFileSync('src/ui/si-mode.ts', 'utf8');
    expect(src).toMatch(/title="[^"]*"[^>]*>Apply Section Fields<|Apply Section Fields<\/button>|'Apply Section Fields'/);
    expect(src).toContain('Apply Section Fields leaves them off');
    expect(src).not.toContain('Apply Default Fields');
  });

  it('files that could not be read are spoken of as many when there are many', async () => {
    const { p, mode } = await open({ kind: 'section', id: DATA_SECTION });
    const bad = (name: string): File => Object.assign(new File(['x'], name), { arrayBuffer: () => Promise.reject(new Error('gone')) });
    const add = (names: string[]): Promise<void> => (mode as unknown as { addReports(c: unknown, f: File[]): Promise<void> }).addReports(p.compounds[0], names.map(bad));
    await add(['a.csv', 'b.csv']);
    expect(flashes.at(-1)).toMatch(/so they were not added\. Check that the files are .* add them again/);
    await add(['a.csv']);
    expect(flashes.at(-1)).toMatch(/so it was not added\. Check that the file is .* add it again/);
  });

  it('Landscape draws an open scheme page’s scheme again', async () => {
    const { p, mode, tab } = await open({ kind: 'section', id: TEXT_SECTION });
    const k = await p.addScheme(DATA_SECTION);
    tab.sheetState = { pick: { kind: 'scheme', id: k.id } };
    show(mode, null);
    show(mode, tab);
    await tick(80);
    const inner = mode as unknown as { schemePage: { drawPreview(): Promise<void> }; sectionPageLook(w: string, v: string): Promise<void> };
    const drawn = vi.spyOn(inner.schemePage, 'drawPreview');
    await inner.sectionPageLook('orient', 'landscape');
    expect(p.section(DATA_SECTION).data.orientation).toBe('landscape');
    expect(drawn).toHaveBeenCalled();
  });
});

describe('Project Settings ▸ NMR Impurities', () => {
  it('takes a shift typed with an en dash for its minus, or a decimal comma', () => {
    // (made-up rows: how the number is read, not its value, is tested)
    expect(impurityRowFrom(true, 'CDCl3', '1H', '–0.07', 'silicone')?.shift).toBe(-0.07);
    expect(impurityRowFrom(true, 'CDCl3', '1H', '−0.07', 'silicone')?.shift).toBe(-0.07);
    expect(impurityRowFrom(true, 'CDCl3', '1H', '2,17', 'acetone')?.shift).toBe(2.17);
    expect(impurityRowFrom(true, 'CDCl3', '1H', '2.17 ppm', 'acetone')).toBeNull();
  });

  it('says which row was left out because its shift is not a number', async () => {
    const { p } = await openProject();
    const said: string[] = [];
    askHook = async (title, fields, opts) => {
      if (title !== 'NMR Impurities') return null;
      const shifts = opts.body!.querySelectorAll<HTMLInputElement>('.si-imp-shift');
      shifts[0].value = 'about 2.1';
      return Object.fromEntries(fields.map((x) => [x.name, x.value]));
    };
    const before = projectImpurityTable(p.settings).length;
    siSettingsWindow(p, { save: async (c: () => void) => { await c(); }, chooseDrawingStyle: async () => null, dictionaryChanged: () => {}, say: (m: string) => { said.push(m); } } as never, 'impurities');
    await vi.waitFor(() => expect(said.length).toBe(1), { timeout: 3000 });
    expect(said[0]).toContain('“about 2.1”');
    expect(projectImpurityTable(p.settings).length).toBe(before - 1);
  });
});

describe('a text box’s waiting saves', () => {
  it('end when the box is gone for good, after what was typed was saved', async () => {
    const saved: string[] = [];
    const box = new SiRichBox('One', { label: (r: string) => r, changed: (t: string) => { saved.push(t); } }, true);
    const type = (text: string): void => { box.el.textContent = text; box.el.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'o' })); };
    document.body.append(box.el);
    type('One two');
    box.commit();
    type('One two three');
    box.dispose();
    await tick(900);
    expect(saved).toEqual(['One two']);
  });

  it('still save what was typed', async () => {
    const saved: string[] = [];
    const box = new SiRichBox('One', { label: (r: string) => r, changed: (t: string) => { saved.push(t); } }, true);
    document.body.append(box.el);
    box.el.textContent = 'One two';
    box.el.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'o' }));
    await vi.waitFor(() => expect(saved).toEqual(['One two']), { timeout: 3000 });
  });
});
