// @vitest-environment jsdom
// More changes to an SI project that could not be saved and must not go in with the next save: the front page, sections
// moved, added and deleted, what comes back from the Trash, and files put in a field. The project is the hand-written
// fixture and the texts are made up; no chemistry values are checked.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ALL_FIELDS } from '../src/si/fields';
import type { MemoryFolder } from '../src/si/folder';
import { fieldKeys, flagsOf, type Json, type SiProject, valuesOf } from '../src/si/project';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { applyPlan } from '../src/si/si-import-apply';
import { SiFrontPage } from '../src/ui/si-front';
import './doc-mode-harness';
import { decode, flashes, makeMode, modalWindows, openProject, show, tabOf } from './review-batch06-helpers';

beforeAll(modalWindows);

const FULL = 'The disk is full.';
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
/** Everything the project holds in memory that is saved, and where its sections are. */
const held = (p: SiProject): string => {
  const tree = (l: readonly SiProject['top'][number][]): unknown => l.map((s) => [s.id, s.parentId, tree(s.children)]);
  return JSON.stringify([p.settings, tree(p.top), [...p.anchored].map(([k, l]) => [k, l.map((s) => s.id)]), p.sections.map((s) => [s.name, s.data]), p.dataSections.map((s) => s.items.map((i) => [i.id, i.data, i.kind === 'scheme' ? i.children.map((c) => c.id) : 0])), p.compounds.map((c) => [c.id, c.data])],
    (key, v: unknown) => (key === 'compound_order' || key === 'children' ? undefined : v));
};
/** Every file, with the Trash's (but what Undo keeps), and its text. */
const files = (f: MemoryFolder): string[] => [...f.files].filter(([k]) => !/^(?:build|\.)/i.test(k)).map(([k, b]) => `${k}: ${new TextDecoder().decode(b)}`).sort();
/** `run` while nothing whose path ends in `end` can be written (from its `from`th time on). */
async function whenFull<T>(p: SiProject, end: string, run: () => Promise<T>, from = 1): Promise<T> {
  const folder = p.folder, real = folder.writeText.bind(folder);
  let n = 0;
  const full = vi.spyOn(folder, 'writeText').mockImplementation((rel: string, text: string) => (rel.endsWith(end) && ++n >= from ? Promise.reject(new Error(FULL)) : real(rel, text)));
  try { return await run(); } finally { full.mockRestore(); }
}
/** Each of `changes` is refused by a full disk, and leaves the project, in memory and in its folder, as it was. */
async function leavesNothing(p: SiProject, f: MemoryFolder, end: string, changes: Record<string, () => Promise<unknown>>): Promise<void> {
  for (const c of p.compounds) { flagsOf(c); valuesOf(c); fieldKeys(c); await p.saveCompound(c); }
  for (const s of p.sections) await p.saveSection(s);
  for (const k of p.schemes) await p.saveScheme(k);
  await p.saveSettings();
  const had = held(p), stored = files(f);
  for (const [name, change] of Object.entries(changes)) {
    await whenFull(p, end, () => expect(change(), name).rejects.toThrow(FULL));
    expect(held(p), name).toBe(had);
    expect(files(f), name).toEqual(stored);
  }
}

describe('sections', () => {
  it('added, moved or deleted, that could not be saved are as they were', async () => {
    const { p, f } = await openProject();
    const outer = await p.addSection('text', 'Outer'), inner = await p.addSection('text', 'Inner', 0, outer.id), last = await p.addSection('text', 'Last');
    await p.writeSectionText(inner, 'Some text.');
    await leavesNothing(p, f, 'project.json', {
      add: () => p.addSection('text', 'New', 0),
      'add inside': () => p.addSection('data', 'New', 0, outer.id),
      move: () => p.moveSection(last.id, 0, null),
      'move in': () => p.moveSection(last.id, 0, outer.id),
      'move out': () => p.moveSection(inner.id, 0, null),
      delete: () => p.deleteSection(outer.id),
      'delete a sub-section': () => p.deleteSection(inner.id),
    });
    // (and it can be changed again: it is no section in the Trash)
    await p.writeSectionText(inner, 'Other text.');
    await p.moveSection(inner.id, 0, null);
    expect(p.top[0]).toBe(inner);
  });
  it('an X-ray structure under its compound stays under it', async () => {
    const { p, f } = await openProject(), x = await p.addSection('xray', 'X-ray'), c = p.compounds[0];
    await p.changeSection(x, ['compound'], () => { x.data.compound = c.id; });
    await p.setXrayUnderCompound(x.id, true);
    await leavesNothing(p, f, 'project.json', { move: () => p.moveSection(x.id, 0, null), delete: () => p.deleteSection(x.id) });
    expect(p.anchored.get(c.id)).toEqual([x]);
  });
  it('a scheme page that was not deleted or moved, and a section’s file that was not replaced', async () => {
    const { p, f } = await openProject(), s = p.dataSections[0], k = p.schemes[0], x = await p.addSection('xray', 'X-ray');
    await p.addScheme(s.id);
    await p.attachSectionFile(x, 'one.cif', bytes('data_one'));
    await leavesNothing(p, f, 'section.json', {
      delete: () => p.deleteScheme(k.id),
      move: () => p.moveScheme(k.id, s.id, s.items.length),
      'another file': () => p.attachSectionFile(x, 'two.cif', bytes('data_two')),
      'the same name': () => p.attachSectionFile(x, 'one.cif', bytes('data_new')),
    });
  });
  it('nothing stays in a Trash item that could not be described', async () => {
    const { p, f } = await openProject(), s = await p.addSection('text', 'Mine'), had = files(f);
    await whenFull(p, 'entry.json', () => expect(p.deleteSection(s.id)).rejects.toThrow('nothing was deleted'), 2);
    expect(files(f)).toEqual(had);
    expect(p.sections).toContain(s);
  });
});

describe('the Trash', () => {
  it('keeps what could not be put back', async () => {
    const { p, f } = await openProject(), s = p.dataSections[0], k = p.schemes[0], c = p.compounds.find((x) => !x.schemeId)!;
    const gp = String((await p.addGeneralProcedure(s.id)).id);
    await p.writeGpText(gp, 'Stir.');
    await p.deleteGeneralProcedure(gp);
    await p.addHrmsReport(c, 'report.pdf', bytes('%PDF'));
    await p.removeHrmsReport(c, 'report.pdf');
    await p.removeField(c, 'hrms');
    await p.attachListed(c, { key: 'spectra' }, 'spectra', [{ name: 'a.png', bytes: bytes('a'), original: { ext: 'emf', bytes: bytes('b') }, item: (file) => ({ file, type: '1H' }) }]);
    await p.removeAttachment(c, ALL_FIELDS.get('spectra')!, 'a.png');
    const other = await p.addCompound(s.id);
    await p.deleteCompound(other.id);
    await p.deleteScheme(k.id);
    const trash = await listTrash(p);
    const of = (kind: string, key = ''): string => trash.find((e) => e.kind === kind && (!key || e.info.field_key === key))!.id;
    await leavesNothing(p, f, 'compound.json', { report: () => restoreFromTrash(p, of('compound_file', 'hrms_reports')), spectrum: () => restoreFromTrash(p, of('compound_file', 'spectra')) });
    await leavesNothing(p, f, 'section.json', { gp: () => restoreFromTrash(p, of('gp')), compound: () => restoreFromTrash(p, of('compound')), scheme: () => restoreFromTrash(p, of('scheme')) });
    // (each still comes back)
    for (const e of trash) await restoreFromTrash(p, e.id);
    expect(await listTrash(p)).toEqual([]);
  });
});

describe('files put in a field', () => {
  it('that could not be saved are neither listed nor left in the folder', async () => {
    const { p, f } = await openProject(), c = p.compounds[0];
    await p.removeField(c, 'spectra');
    const add = (): Promise<void> => p.attachListed(c, { key: 'spectra' }, 'spectra', [{ name: 'a.png', bytes: bytes('a'), original: { ext: 'emf', bytes: bytes('b') }, item: (file) => ({ file }) }]);
    await leavesNothing(p, f, 'compound.json', { add });
    await add();
    expect(fieldKeys(c)).toContain('spectra');
    expect((valuesOf(c).spectra as Json[]).at(-1)).toEqual({ file: 'a.png', original: 'a.emf' });
  });
  it('from Add Files too', async () => {
    const { p, f } = await openProject(), c = p.compounds[0], mode = makeMode({ pickFiles: async () => [{ name: 'x.png', bytes: bytes('x') }, { name: 'y.png', bytes: bytes('y') }] });
    show(mode, tabOf(p));
    const add = (): Promise<void> => (mode as unknown as { addFiles(c: unknown, d: unknown): Promise<void> }).addFiles(c, ALL_FIELDS.get('spectra'));
    for (const x of p.compounds) valuesOf(x);
    const had = JSON.stringify(valuesOf(c).spectra ?? null), stored = files(f);
    flashes.length = 0;
    await whenFull(p, 'compound.json', add);
    expect(flashes.join()).toContain(FULL);
    expect(JSON.stringify(valuesOf(c).spectra ?? null)).toBe(had);
    expect(files(f)).toEqual(stored);
    await add();
    expect((valuesOf(c).spectra as Json[]).slice(-2).map((x) => x.file)).toEqual(['x.png', 'y.png']);
  });
});

describe('the front page', () => {
  const page = async () => {
    const { p, f } = await openProject();
    p.settings.authors = [{ name: 'Researcher', affiliations: ['a'], corresponding: false, email: '' }, { name: 'Another', affiliations: [], corresponding: false, email: '' }];
    p.settings.affiliations = [{ marker: 'a', text: 'Example Lab' }, { marker: 'b', text: 'Example University' }];
    await p.saveSettings();
    let front!: SiFrontPage;
    const said: string[] = [];
    const draw = (): void => {
      front = new SiFrontPage({ project: p, flash: (m: string) => said.push(m), label: () => '', mentionable: () => [], titleChanged: () => {}, redraw: () => draw() } as never);
      document.body.replaceChildren(front.el, front.coverSpacing);
    };
    draw();
    const box = (label: string): HTMLInputElement => document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
    const type = (label: string, v: string): void => { box(label).value = v; box(label).dispatchEvent(new Event('change')); };
    const click = (i: HTMLElement): void => { i.click(); };
    return { p, f, said, box, type, click, settled: () => front.settled(), commit: () => front.commit(), add: () => front.add('author') };
  };
  it('a change that could not be saved is not in the settings, and stays in its box to be saved later', async () => {
    const { p, f, said, box, type, settled, commit } = await page(), had = JSON.stringify(p.settings);
    const typed: Record<string, string> = { Title: 'A title', 'Cover heading': 'Data', 'Author 1': 'Someone', "Author 1's note marks": 'a, b', "Author 1's email": 'jdoe@example.com', "Author note 1's mark": 'x', 'Author note 1': 'Another lab', 'Contents title': 'Contents', 'Text block heading': 'Methods' };
    await whenFull(p, 'project.json', async () => { for (const [k, v] of Object.entries(typed)) type(k, v); await settled(); });
    expect(said).toHaveLength(Object.keys(typed).length);
    expect(JSON.stringify(p.settings)).toBe(had);
    for (const [k, v] of Object.entries(typed)) expect(box(k).value, k).toBe(v);
    // (saved as the page is left)
    await commit();
    const now = JSON.parse(decode(f, 'project.json')) as Json;
    expect(now).toMatchObject({ title: 'A title', cover: { heading: 'Data' }, authors: [{ name: 'Someone', affiliations: ['a', 'b'], email: 'jdoe@example.com' }, { name: 'Another' }], affiliations: [{ marker: 'x', text: 'Another lab' }, { marker: 'b' }], toc: { title: 'Contents' }, general_information: { heading: 'Methods' } });
  });
  it('two changes to one box, the first one saved', async () => {
    const { p, type, settled } = await page();
    await whenFull(p, 'project.json', async () => { type('Title', 'One'); type('Title', 'Two'); await settled(); }, 2);
    expect(p.settings.title).toBe('One');
  });
  it('a check box, a list and an author added show what is saved', async () => {
    const { p, click, settled, add } = await page(), had = JSON.stringify(p.settings);
    const boxes = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')], checked = boxes().map((b) => b.checked);
    await whenFull(p, 'project.json', async () => {
      for (const b of boxes().filter((x) => !x.disabled)) { click(b); await settled(); }
      await new Promise((r) => setTimeout(r));
      expect(boxes().map((b) => b.checked)).toEqual(checked);
      for (const cls of ['.si-front-author', '.si-front-aff']) for (const t of ['Move up', 'Remove']) {
        click([...document.querySelectorAll<HTMLElement>(`${cls}:last-child .si-mini`)].find((b) => b.title.startsWith(t))!);
        await settled();
      }
      add();
      await settled();
    });
    expect(JSON.stringify(p.settings)).toBe(had);
    expect(document.querySelectorAll('.si-front-author')).toHaveLength(2);
  });
});

describe('Import SI', () => {
  it('a cover that could not be saved is not in the settings', async () => {
    const { p } = await openProject();
    delete p.settings.authors;
    delete p.settings.affiliations;
    await p.saveSettings();
    const had = JSON.stringify(p.settings);
    const plan = { gps: [], compounds: [], references: [], cover: { keep: true, title: 'T', authors: [{ name: 'Researcher', affiliations: ['a'], corresponding: true, email: '' }], affiliations: [{ marker: 'a', text: 'Example Lab' }] }, sections: [], spectra: [] };
    await whenFull(p, 'project.json', () => expect(applyPlan(p, plan as never, 'si.docx')).rejects.toThrow(FULL));
    expect(JSON.stringify(p.settings)).toBe(had);
  });
});
