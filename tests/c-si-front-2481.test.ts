// @vitest-environment jsdom
// An SI project's front page saved while another program changes the project (coordinators #2481): whose value stays,
// and in which row. The project is the hand-written fixture; the names are placeholders.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemoryFolder } from '../src/si/folder';
import * as outside from '../src/si/outside-change';
import type { Json, SiProject } from '../src/si/project';
import { SiFrontPage } from '../src/ui/si-front';
import { browserParts, failing, inside, set } from './c-si-helpers';
import { decode, flashes, makeMode, openProject, show, tabOf, tick } from './review-batch06-helpers';

beforeAll(browserParts);
beforeEach(() => { document.body.replaceChildren(); flashes.length = 0; vi.restoreAllMocks(); });

const json = (f: MemoryFolder, path = 'project.json'): Json => JSON.parse(decode(f, path)) as Json;
/** Another program saves a JSON file. */
const elsewhere = async (f: MemoryFolder, change: (o: Json) => void, path = 'project.json'): Promise<void> => { const o = json(f, path); change(o); await f.writeText(path, JSON.stringify(o)); };
const author = (name: string): Json => ({ name, affiliations: [], corresponding: false, email: '' });
const box = (label: string): HTMLInputElement => document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
/** Typed, not left: saved 0.7 s after the last key. */
const typing = (at: HTMLInputElement, v: string): void => { at.focus(); at.value = v; at.dispatchEvent(new Event('input', { bubbles: true })); };
/** `then` runs as project.json is read for the first save, before what another program changed in it is taken in. */
const whileSaving = (p: SiProject, then: () => void): void => {
  const real = p.folder.readText.bind(p.folder), taking = inside(p).takeOutsideChange as (...a: unknown[]) => Promise<void>;
  let on = false, done = false;
  inside(p).takeOutsideChange = (...a: unknown[]) => { on = a[0] === 'project.json'; return taking.apply(p, a); };
  vi.spyOn(p.folder, 'readText').mockImplementation(async (rel: string) => { const got = await real(rel); if (on && !done && rel === 'project.json') { done = true; then(); } return got; });
};
const project = async () => {
  const got = await openProject();
  got.p.settings.authors = ['Researcher', 'Another', 'Third'].map(author);
  await got.p.saveSettings();
  return got;
};
/** The front page alone, not drawn again by itself. */
const page = async () => {
  const { p, f } = await project(), said: string[] = [];
  const front = new SiFrontPage({ project: p, flash: (m: string) => said.push(m), label: () => '', mentionable: () => [], titleChanged: () => {}, redraw: () => {}, saved: () => said.push(...p.leftUndone.splice(0)) } as never);
  document.body.replaceChildren(front.el);
  return { p, f, said, front, settle: async () => { await front.commit(); await front.commit(); } };
};
/** The page in the SI Project window, drawn again as there. */
const shown = async () => {
  const { p, f } = await project(), mode = makeMode();
  show(mode, tabOf(p));
  const m = mode as unknown as { pick: object; shownKey: string; refresh(): void };
  m.pick = { kind: 'project' }; m.shownKey = ''; m.refresh();
  await tick(20);
  return { p, f };
};

describe('authors that another program changed too', () => {
  it('one typed in is saved beside another one changed there', async () => {
    const { f, said, settle } = await page();
    await elsewhere(f, (o) => { (o.authors as Json[])[2].email = 'third@example.com'; (o.authors as Json[]).unshift(author('New')); });
    set(box("Author 1's email"), 'jdoe@example.com');
    await settle();
    expect([(json(f).authors as Json[]).map((a) => [a.name, a.email]), said]).toEqual([[['New', ''], ['Researcher', 'jdoe@example.com'], ['Another', ''], ['Third', 'third@example.com']], []]);
  });
  it('one typed in while a save is being written keeps the other program’s change of another', async () => {
    const { p, f, said, settle } = await page();
    await elsewhere(f, (o) => { (o.authors as Json[])[2].email = 'third@example.com'; });
    whileSaving(p, () => set(box("Author 1's email"), 'jdoe@example.com'));
    set(box('Title'), 'New');
    await settle();
    expect([(json(f).authors as Json[]).map((a) => a.email), said]).toEqual([['jdoe@example.com', '', 'third@example.com'], []]);
  });
  it('one typed in after another box was refused goes in its row, and what that program changed stays', async () => {
    const { p, f, said, front, settle } = await page();
    await elsewhere(f, (o) => { const [a, b, c] = o.authors as Json[]; o.title = 'Theirs'; o.authors = [b, a, { ...c, email: 'third@example.com' }]; });
    set(box('Title'), 'Mine');
    await settle();
    const again = new SiFrontPage({ project: p, flash: (m: string) => said.push(m), label: () => '', mentionable: () => [], titleChanged: () => {}, redraw: () => {} } as never);
    front.el.replaceWith(again.el);
    said.length = 0;
    set(box("Author 1's email"), 'jdoe@example.com');
    await again.commit();
    expect([(json(f).authors as Json[]).map((a) => [a.name, a.email]), said]).toEqual([[['Another', 'jdoe@example.com'], ['Researcher', ''], ['Third', 'third@example.com']], []]);
  });
  it('one typed in while the change of another is being refused is saved', async () => {
    const { p, f, settle } = await page();
    await elsewhere(f, (o) => { (o.authors as Json[])[0].email = 'theirs@example.com'; });
    whileSaving(p, () => set(box("Author 2's email"), 'jdoe@example.com'));
    set(box("Author 1's email"), 'mine@example.com');
    await settle();
    expect((json(f).authors as Json[]).map((a) => a.email)).toEqual(['theirs@example.com', 'jdoe@example.com', '']);
  });
  it('one that could not be saved after that is not left in the settings', async () => {
    const { p, f, settle } = await page();
    await elsewhere(f, (o) => { (o.authors as Json[])[2].email = 'third@example.com'; });
    whileSaving(p, () => set(box("Author 2's email"), 'jdoe@example.com'));
    const real = p.folder.writeText.bind(p.folder);
    let n = 0;
    vi.spyOn(p.folder, 'writeText').mockImplementation(async (rel: string, text: string) => { if (rel === 'project.json' && ++n === 2) throw new Error('The disk is full.'); await real(rel, text); });
    set(box("Author 1's email"), 'one@example.com');
    await settle();
    const saved = ['one@example.com', '', 'third@example.com'];
    expect([(json(f).authors as Json[]).map((a) => a.email), (p.settings.authors as Json[]).map((a) => a.email)]).toEqual([saved, saved]);
  });
  it('one typed in on a page drawn again during the save goes in its row', async () => {
    const { p, f, front, settle } = await page();
    await elsewhere(f, (o) => { (o.authors as Json[]).unshift(author('New')); });
    let again!: SiFrontPage;
    whileSaving(p, () => {
      again = new SiFrontPage({ project: p, flash: () => {}, label: () => '', mentionable: () => [], titleChanged: () => {}, redraw: () => {} } as never);
      front.el.replaceWith(again.el);
    });
    set(box('Title'), 'New title');
    await settle();
    set(box('Author 1'), 'Researcher B');
    await again.commit();
    expect((json(f).authors as Json[]).map((a) => a.name)).toEqual(['New', 'Researcher B', 'Another', 'Third']);
  });
  it('are joined only where each row is known', () => {
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(author), typed = { ...a, email: 'jdoe@example.com' }, joinRows = outside.joinRows;
    // (typed in here, moved there; and the other way around)
    expect(joinRows([a, b, c], [typed, b, c], [c, b, a])).toEqual([c, b, typed]);
    expect(joinRows([a, b, c], [c, a], [typed, b, c])).toEqual([c, typed]);
    // (changed on both sides, taken off there, or one of two that are the same)
    expect(joinRows([a, b], [typed, b], [d, b])).toBeNull();
    expect(joinRows([a, b, c], [typed, b, c], [b, c])).toBeNull();
    expect(joinRows([a, a, c], [typed, a, c], [c, a, a])).toBeNull();
    // (both sides agree already on what is newer than `base`; rows typed in go with their rows)
    expect(joinRows([a, b, c], [b, { ...a, email: 'x' }, c], [b, a, c])).toEqual([b, { ...a, email: 'x' }, c]);
    expect(joinRows([a, b], [typed, { ...b, email: 'x' }], [b, a])).toEqual([{ ...b, email: 'x' }, typed]);
    expect(joinRows([a, b], [typed, b], [b, d])).toBeNull();
    // (moved on both sides)
    expect(joinRows([a, b, c], [b, a, c], [b, c, a])).toBeNull();
    // (two empty rows, one filled in)
    expect(joinRows([a, d, d], [a, d, b], [typed, d, d])).toEqual([typed, d, b]);
  });
});

it('text typed in a row while the move of another can’t be saved stays with its author', async () => {
  const { p, f } = await shown();
  const real = p.folder.writeText.bind(p.folder);
  let n = 0;
  vi.spyOn(p.folder, 'writeText').mockImplementation(async (rel: string, text: string) => { if (rel === 'project.json' && !n++) throw new Error('The disk is full.'); await real(rel, text); });
  [...document.querySelectorAll('button')].filter((b) => b.textContent === '▲')[1].click();
  typing(box('Author 1'), 'Researcher B');
  await tick(1200);
  expect([(json(f).authors as Json[]).map((a) => a.name), box('Author 1').value]).toEqual([['Researcher B', 'Another', 'Third'], 'Researcher B']);
});

it('text typed in a row that was moved meanwhile, and could not be saved, is in that row’s box', async () => {
  const { p, f, front } = await page(), real = p.folder.writeText.bind(p.folder);
  let n = 0;
  vi.spyOn(p.folder, 'writeText').mockImplementation(async (rel: string, text: string) => { if (rel === 'project.json' && ++n === 2) throw new Error('The disk is full.'); await real(rel, text); });
  [...document.querySelectorAll('button')].filter((b) => b.textContent === '▲')[1].click();
  set(box('Author 1'), 'Researcher B');
  await front.settled();
  const again = new SiFrontPage({ project: p, flash: () => {}, label: () => '', mentionable: () => [], titleChanged: () => {}, redraw: () => {} } as never);
  front.el.replaceWith(again.el);
  expect([box('Author 1').value, box('Author 2').value]).toEqual(['Another', 'Researcher B']);
  await again.commit();
  expect((json(f).authors as Json[]).map((a) => a.name)).toEqual(['Another', 'Researcher B', 'Third']);
});

describe('a box that another program changed too', () => {
  it('shows that program’s value once its own is refused, and does not save its own again by itself', async () => {
    const { f } = await shown();
    await elsewhere(f, (o) => { o.title = 'Theirs'; });
    typing(box('Title'), 'Mine');
    await tick(1800);
    expect([json(f).title, box('Title').value]).toEqual(['Theirs', 'Theirs']);
    // (typed once more, it is saved)
    typing(box('Title'), 'Mine');
    await tick(1000);
    expect(json(f).title).toBe('Mine');
  });
  it('says so when it is still being typed in, and keeps what is typed', async () => {
    const { p, f, said, settle } = await page();
    await elsewhere(f, (o) => { o.title = 'Theirs'; });
    whileSaving(p, () => typing(box('Title'), 'Mine'));
    set(box("Author 1's email"), 'jdoe@example.com');
    await settle();
    expect([json(f).title, said.filter((x) => x.includes('Title') && x.includes('Theirs')).length]).toEqual(['Mine', 1]);
  });
  it('says nothing when that program changed something else', async () => {
    const { p, f, said, settle } = await page();
    // (a heading as it is by itself is stored as none)
    set(box('Cover heading'), box('Cover heading').placeholder);
    await settle();
    await elsewhere(f, (o) => { (o.authors as Json[])[2].email = 'third@example.com'; });
    whileSaving(p, () => typing(box('Cover heading'), 'SI'));
    set(box('Title'), 'New');
    await settle();
    expect(said).toEqual([]);
  });
  it('is asked about again when the next save was waiting as the first was refused', async () => {
    const { p, f, said, settle } = await page();
    await elsewhere(f, (o) => { o.title = 'Theirs'; });
    whileSaving(p, () => set(box('Title'), 'Mine 2'));
    set(box('Title'), 'Mine');
    await settle();
    expect([json(f).title, p.settings.title, said.filter((x) => x.includes('Another program changed')).length]).toEqual(['Theirs', 'Theirs', 2]);
  });
  it('is not kept as not saved when it was refused, and the next save fails', async () => {
    const { p, f, front, settle } = await page();
    await elsewhere(f, (o) => { o.title = 'Theirs'; });
    whileSaving(p, () => { set(box("Author 1's email"), 'jdoe@example.com'); });
    let full: (() => void) | null = null;
    const track = inside(p).asking as (e: unknown) => void;
    inside(p).asking = (e: unknown) => { track.call(p, e); full = failing(p, 'project.json'); };
    set(box('Title'), 'Mine');
    await settle();
    full!();
    const again = new SiFrontPage({ project: p, flash: () => {}, label: () => '', mentionable: () => [], titleChanged: () => {}, redraw: () => {} } as never);
    front.el.replaceWith(again.el);
    expect([box('Title').value, box("Author 1's email").value]).toEqual(['Theirs', 'jdoe@example.com']);
  });
});

it('the contents list names the text block as it is saved when a new heading can’t be', async () => {
  const { p, settle } = await page(), full = failing(p, 'project.json');
  set(box('Text block heading'), 'Methods');
  await settle();
  full();
  expect(document.querySelector('[data-si-toc-block]')!.textContent).toContain('General Information');
});

it('an X-ray structure that another program took out from under its compound, into a section, goes there', async () => {
  const { p, f } = await openProject(), a = p.compounds[0], home = await p.addSection('text', 'Crystals'), x = await p.addSection('xray', 'X-ray');
  x.data.compound = a.id;
  await p.saveSection(x);
  await p.setXrayUnderCompound(x.id, true);
  await elsewhere(f, (o) => { o.anchored = false; }, `${x.folder}/section.json`);
  await elsewhere(f, (o) => { const node = (o.section_tree as Json[]).find((n) => n.id === home.id)!; node.children = [{ id: x.id }]; });
  await p.changeSection(x, ['caption'], () => { x.data.caption = 'Made up'; });
  expect([x.parentId, home.children.includes(x), p.top.includes(x)]).toEqual([home.id, true, false]);
  await p.saveSettings();
  expect((json(f).section_tree as Json[]).find((n) => n.id === home.id)!.children).toMatchObject([{ id: x.id }]);
});
