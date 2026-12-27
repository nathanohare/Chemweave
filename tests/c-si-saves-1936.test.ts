// @vitest-environment jsdom
// Changes to an SI project that were refused or could not be saved: whose version stays, in memory and in the
// folder (coordinators #2481). The project is the hand-written fixture; the texts are made up.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemoryFolder } from '../src/si/folder';
import { ChangedOutsideError, type Json, type SiProject } from '../src/si/project';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { SiFrontPage } from '../src/ui/si-front';
import { SiRichBox } from '../src/ui/si-rich';
import { SiXrayPage } from '../src/ui/si-xray';
import { browserParts, failing, inside, set } from './c-si-helpers';
import { decode, flashes, makeMode, openProject, show, tabOf, tick } from './review-batch06-helpers';

beforeAll(browserParts);
beforeEach(() => { document.body.replaceChildren(); flashes.length = 0; });

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const json = (f: MemoryFolder, path: string): Json => JSON.parse(decode(f, path)) as Json;
/** Another program saves a JSON file. */
const elsewhere = async (f: MemoryFolder, path: string, change: (o: Json) => void): Promise<void> => { const o = json(f, path); change(o); await f.writeText(path, JSON.stringify(o)); };
const underOf = (p: SiProject, id: string): string | undefined => [...p.anchored].find(([, l]) => l.some((s) => s.id === id))?.[0];

describe('an X-ray structure under its compound', () => {
  const under = async () => {
    const { p, f } = await openProject(), [a, b, c] = p.compounds, x = await p.addSection('xray', 'X-ray');
    x.data.compound = a.id;
    await p.saveSection(x);
    await p.setXrayUnderCompound(x.id, true);
    return { p, f, x, a, b, c, path: `${x.folder}/section.json` };
  };
  it('goes where another program put it when the compound chosen here is refused', async () => {
    const { p, f, x, a, b, c, path } = await under(), said: string[] = [];
    const page = new SiXrayPage({ project: p, section: x, compounds: () => [], settings: () => ({}), flash: (m: string) => said.push(m), redraw: () => {}, label: () => '', mentionable: () => [] } as never);
    expect(underOf(p, x.id)).toBe(a.id);
    await elsewhere(f, path, (o) => { o.compound = c.id; });
    expect(await inside(page).save({ compound: b.id })).toBe(false);
    expect(said.join()).toContain('Another program changed');
    expect([x.data.compound, underOf(p, x.id), json(f, path).compound]).toEqual([c.id, c.id, c.id]);
  });
  it('gets the place of its own that another program gave it', async () => {
    const { p, f, x, path } = await under();
    await elsewhere(f, path, (o) => { o.anchored = false; });
    await p.changeSection(x, ['caption'], () => { x.data.caption = 'Made up'; });
    expect([underOf(p, x.id), p.top.includes(x), json(f, path).caption]).toEqual([undefined, true, 'Made up']);
  });
});

describe('a file that another program has half written', () => {
  it('is not written over after a compound could not be made a scheme page', async () => {
    const { p, f } = await openProject(), c = p.compounds.find((x) => !x.schemeId)!, path = `${p.section(c.sectionId).folder}/section.json`, had = p.schemes.length;
    const real = p.folder.writeText.bind(p.folder);
    let n = 0;
    // (half synced once the new scheme page is listed in it)
    const mine = vi.spyOn(p.folder, 'writeText').mockImplementation(async (rel: string, text: string) => { await real(rel, text); if (rel === path && ++n === 1) await real(rel, '{"half": '); });
    await expect(p.convertToScheme(c.id)).rejects.toBeInstanceOf(ChangedOutsideError);
    mine.mockRestore();
    expect(decode(f, path)).toBe('{"half": ');
    expect([p.schemes.length, c.schemeId]).toEqual([had, null]);
  });
  it('is not written over unasked after a save nobody was told of', async () => {
    const { p, f } = await openProject(), x = await p.addSection('xray', 'X-ray');
    x.data.compound = p.compounds[0].id;
    await p.saveSection(x);
    await f.writeText('project.json', '{"half": ');
    await p.setXrayUnderCompound(x.id, true);
    await expect(p.changeSettings(['title'], () => { p.settings.title = 'New'; })).rejects.toBeInstanceOf(ChangedOutsideError);
    expect(decode(f, 'project.json')).toBe('{"half": ');
  });
});

describe('the order another program saved', () => {
  it('stays when a scheme page could not be moved to another section', async () => {
    const { p, f } = await openProject(), s = p.dataSections[0], k = p.schemes[0], other = await p.addSection('data', 'Other');
    while (s.items.length < 4) await p.addCompound(s.id, undefined, 'New');
    const was = s.items.map((i) => i.id), theirs = [...was].reverse();
    await elsewhere(f, `${s.folder}/section.json`, (o) => { o.compound_order = theirs; });
    const full = failing(p, `${other.folder}/section.json`);
    await expect(p.moveScheme(k.id, other.id, 0)).rejects.toThrow('The disk is full.');
    full();
    const rest = (l: unknown): unknown[] => (l as string[]).filter((id) => id !== k.id);
    expect(rest(s.items.map((i) => i.id))).toEqual(rest(theirs));
    expect(json(f, `${s.folder}/section.json`).compound_order).toEqual(s.items.map((i) => i.id));
    expect(s.items).toContain(k);
  });
});

describe('restored from the Trash', () => {
  it('a compound of a scheme page goes where it was among the others', async () => {
    const { p } = await openProject(), page = p.schemes[0];
    while (page.children.length < 3) await p.addSchemeCompound(page, page.children.length, 'New');
    const order = page.children.map((c) => c.id), folder = p.folder, real = folder.move.bind(folder), stuck = page.children[0].folder;
    const full = failing(p, 'section.json'), open = vi.spyOn(folder, 'move').mockImplementation((from, to) => (from.startsWith('trash/') && to === stuck ? Promise.reject(new Error('It is open.')) : real(from, to)));
    await expect(p.deleteScheme(page.id)).rejects.toThrow('still in the Trash');
    full(); open.mockRestore();
    await p.reload();
    await p.saveScheme(p.scheme(page.id));
    expect(p.scheme(page.id).children.map((c) => c.id)).toEqual(order.slice(1));
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    expect(p.scheme(page.id).children.map((c) => c.id)).toEqual(order);
  });
  it('a figure does not take the place of one listed there whose picture is missing', async () => {
    const { p, f } = await openProject(), s = await p.addSection('text', 'Text'), id = await p.addTextFigure(s, bytes('<svg/>'), 'svg');
    const figure = (Object.keys(s.data.figures as Json)[0]) ?? id;
    await p.writeSectionText(s, `!figure{${figure}}`);
    await p.deleteTextObject(s, 'figure', figure);
    // (another one of the same ID, whose picture isn't synced yet)
    await p.setFigureEntry(s, figure, { file: 'images/other.svg', label: 'Theirs' });
    await p.writeSectionText(s, `!figure{${figure}}`);
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    expect((json(f, `${s.folder}/section.json`).figures as Json)[figure]).toMatchObject({ file: 'images/other.svg', label: 'Theirs' });
    expect(Object.keys(s.data.figures as Json)).toHaveLength(2);
  });
});

it('two figures pasted one after the other are both saved once they can be', async () => {
  const { p, f } = await openProject(), s = await p.addSection('text', 'Text');
  await p.addTextFigure(s, bytes('<svg/>'), 'svg');
  const [from] = Object.keys(s.data.figures as Json), had = await p.readSectionText(s), figures = (): string[] => Object.keys(json(f, `${s.folder}/section.json`).figures as Json).sort();
  const mode = makeMode({});
  show(mode, tabOf(p));
  const box = new SiRichBox('', { label: () => '', mentionable: () => [], changed: () => {} } as never, true);
  document.body.append(box.el);
  const paste = async (id: string, text: string): Promise<void> => { inside(mode).pasteCopies(s, text, [{ from, id, caption: '' }], new Set(), () => box, [had]); await tick(60); };
  const full = failing(p, 'content.txt'), one = `${had}\n!figure{f-one}`, both = `${one}\n!figure{f-two}`;
  await paste('f-one', one);
  await paste('f-two', both);
  full();
  expect(figures()).toEqual([from]);
  box.withPasted!(both, [had]);
  await tick(60);
  expect(figures()).toEqual([from, 'f-one', 'f-two'].sort());
  expect(await p.readSectionText(s)).toBe(both);
  expect(box.withPasted).toBeNull();
});

describe('the front page', () => {
  const page = async () => {
    const { p, f } = await openProject(), said: string[] = [];
    p.settings.authors = ['Researcher', 'Another', 'Third'].map((name) => ({ name, affiliations: [], corresponding: false, email: '' }));
    await p.saveSettings();
    let front!: SiFrontPage;
    const told = vi.fn();
    // (not drawn again by itself: a box may be typed in before it is)
    const draw = (): void => { front = new SiFrontPage({ project: p, flash: (m: string) => said.push(m), label: () => '', mentionable: () => [], titleChanged: () => {}, redraw: () => {}, saved: () => told([...p.leftUndone]) } as never); document.body.replaceChildren(front.el); };
    draw();
    const box = (label: string): HTMLInputElement => document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
    return { p, f, said, told, draw, box, type: async (label: string, v: string): Promise<void> => { set(box(label), v); await front.settled(); }, commit: () => front.commit() };
  };
  it('changes the author of the row, also after another program changed their order', async () => {
    const { p, f, said, type } = await page();
    await elsewhere(f, 'project.json', (o) => { (o.authors as Json[]).reverse(); });
    await type('Title', 'New');
    await type("Author 1's email", 'jdoe@example.com');
    expect(json(f, 'project.json').authors).toMatchObject([{ name: 'Third', email: '' }, { name: 'Another', email: '' }, { name: 'Researcher', email: 'jdoe@example.com' }]);
    // (one that it took off)
    await elsewhere(f, 'project.json', (o) => { (o.authors as Json[]).splice(1, 1); });
    await type('Title', 'Newer');
    await type('Author 2', 'Someone');
    expect((p.settings.authors as Json[]).map((a) => a.name)).toEqual(['Third', 'Researcher']);
    expect(said.at(-1)).toContain('was not saved');
  });
  it('gives up what could not be saved once its box is put back', async () => {
    const { p, draw, type, commit } = await page(), full = failing(p, 'project.json'), had = p.settings.title;
    await type('Title', 'Mine');
    full();
    draw();
    await type('Title', String(had));
    draw();
    await commit();
    expect(p.settings.title).toBe(had);
  });
  it('does not say that a deleted file was written again when it was not', async () => {
    const { p, f, told, type } = await page(), full = failing(p, 'project.json');
    f.files.delete('project.json');
    await type('Title', 'Mine');
    full();
    expect(told).toHaveBeenLastCalledWith([]);
  });
  it('keeps what was typed while a save was getting ready and went in with it, when the next one fails', async () => {
    const { p, f, box, commit } = await page(), real = inside(p).treeToSave as () => Promise<Json[]>;
    let hold = 0;
    inside(p).treeToSave = async () => { const got = await real.call(p); if (!hold++) set(box('Title'), 'Two'); else failing(p, 'project.json'); return got; };
    set(box('Title'), 'One');
    await commit();
    await tick(20);
    expect([json(f, 'project.json').title, p.settings.title]).toEqual(['Two', 'Two']);
  });
});
