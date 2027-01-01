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
    // (two rows that changed places and were typed over, which nothing tells from rows typed over where they are)
    expect(joinRows([a, b], [b, a], [d, author('e')])).toBeNull();
    // (a lab's shared email does not tell two rows)
    const lab = (name: string): Json => ({ ...author(name), email: 'lab@example.com' });
    expect(joinRows([lab('a'), lab('b')], [lab('b'), lab('a')], [lab('x'), lab('y')])).toBeNull();
    // (typed as the next row is, which that program has once only)
    expect(joinRows([a, b], [b, b], [b])).toBeNull();
    // (a blank row filled in on both sides, in lists that differ)
    expect(joinRows([d, d, b], [d, a, b], [c, d, d])).toBeNull();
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

describe('a save refused over one box', () => {
  it('leaves the others that were changed with it saved', async () => {
    const { p, f, settle } = await page();
    await elsewhere(f, (o) => { o.title = 'Theirs'; });
    inside(p).treeToSave = ((real: () => Promise<Json[]>) => { let n = 0; return async () => { const got = await real.call(p); if (!n++) { set(box("Author 2's email"), 'jdoe@example.com'); set(box('Contents title'), 'Contents'); } return got; }; })(inside(p).treeToSave as () => Promise<Json[]>);
    set(box('Title'), 'Mine');
    await settle();
    await settle();
    expect([json(f).title, (json(f).authors as Json[])[1].email, (json(f).toc as Json).title]).toEqual(['Theirs', 'jdoe@example.com', 'Contents']);
  });
  it('also a box that was refused itself before and typed in again', async () => {
    const { f, settle } = await page();
    await elsewhere(f, (o) => { o.title = 'Theirs'; });
    set(box('Title'), 'Mine');
    await settle();
    await elsewhere(f, (o) => { (o.toc as Json | undefined) ??= {}; (o.toc as Json).title = 'Their contents'; });
    set(box('Title'), 'Mine again');
    set(box('Contents title'), 'My contents');
    await settle();
    await settle();
    expect([json(f).title, (json(f).toc as Json).title]).toEqual(['Mine again', 'Their contents']);
  });
  it('leaves a row renamed with it what is still being typed there', async () => {
    const { f, said } = await page();
    await elsewhere(f, (o) => { o.title = 'Theirs'; });
    set(box('Title'), 'Mine');
    set(box('Author 2'), 'Renamed');
    typing(box("Author 2's email"), 'renamed@example.com');
    await tick(1500);
    expect([json(f).title, (json(f).authors as Json[]).map((x) => [x.name, x.email])]).toEqual(['Theirs', [['Researcher', ''], ['Renamed', 'renamed@example.com'], ['Third', '']]]);
    expect(said.join()).not.toContain('list of authors');
  });
  it('does not save what was still being typed in it over that program’s text', async () => {
    const { f } = await shown(), [mine, more] = ['Mine', 'Mine and more'];
    await elsewhere(f, (o) => { o.title = 'Theirs'; });
    const at = box('Title');
    set(at, mine);
    typing(at, more);
    await tick(1800);
    expect(json(f).title).toBe('Theirs');
  });
});

it('a row moved on one page and typed in on the next is back in its place, with its text, when neither could be saved', async () => {
  const { p, front } = await page(), full = failing(p, 'project.json');
  [...document.querySelectorAll('button')].filter((b) => b.textContent === '▲')[1].click();
  const next = (): SiFrontPage => new SiFrontPage({ project: p, flash: () => {}, label: () => '', mentionable: () => [], titleChanged: () => {}, redraw: () => {} } as never);
  const second = next();
  front.el.replaceWith(second.el);
  expect(box('Author 1').value).toBe('Another');
  set(box("Author 1's email"), 'another@example.com');
  await second.settled();
  full();
  second.el.replaceWith(next().el);
  expect([1, 2, 3].map((n) => [box(`Author ${n}`).value, box(`Author ${n}'s email`).value])).toEqual([['Researcher', ''], ['Another', 'another@example.com'], ['Third', '']]);
});

it('typing in a row that could not be taken off here, and was taken off by another program since, is not dropped without a word', async () => {
  const { p, f, said, settle } = await page(), full = failing(p, 'project.json');
  [...document.querySelectorAll('.si-front-author')][1].querySelector<HTMLButtonElement>('[title="Remove this author"]')!.click();
  await settle();
  full();
  await elsewhere(f, (o) => { (o.authors as Json[]).splice(1, 1); });
  set(box('Title'), 'New');
  await settle();
  said.length = 0;
  set(box("Author 2's email"), 'another@example.com');
  await settle();
  expect(said.join()).toContain('Another program changed the list of authors');
});

it('text typed in a row that is then taken off is in its box when neither could be saved, however often the page is drawn', async () => {
  const { p, front } = await page(), full = failing(p, 'project.json');
  const next = (): SiFrontPage => new SiFrontPage({ project: p, flash: () => {}, label: () => '', mentionable: () => [], titleChanged: () => {}, redraw: () => {} } as never);
  set(box("Author 2's email"), 'another@example.com');
  [...document.querySelectorAll('.si-front-author')][1].querySelector<HTMLButtonElement>('[title="Remove this author"]')!.click();
  const second = next();
  front.el.replaceWith(second.el);
  expect([box('Author 1').value, box('Author 2').value]).toEqual(['Researcher', 'Third']);
  // (moved on this one, and typed in on a third)
  [...document.querySelectorAll('button')].filter((b) => b.textContent === '▲')[1].click();
  const third = next();
  second.el.replaceWith(third.el);
  expect(box('Author 1').value).toBe('Third');
  set(box("Author 1's email"), 'third@example.com');
  await third.settled();
  full();
  third.el.replaceWith(next().el);
  expect([1, 2, 3].map((n) => [box(`Author ${n}`).value, box(`Author ${n}'s email`).value])).toEqual([['Researcher', ''], ['Another', 'another@example.com'], ['Third', 'third@example.com']]);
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
  it('is not saved over when typed as a save that took it in is written, as nobody was told of it', async () => {
    const { p, f, said, settle } = await page();
    await elsewhere(f, (o) => { o.title = 'Theirs'; });
    const write = p.folder.writeText.bind(p.folder);
    vi.spyOn(p.folder, 'writeText').mockImplementationOnce(async (...a) => { typing(box('Title'), 'Mine'); await write(...a); });
    set(box("Author 1's email"), 'jdoe@example.com');
    await settle();
    expect([json(f).title, (json(f).authors as Json[])[0].email, said.filter((x) => x.includes('Another program changed')).length]).toEqual(['Theirs', 'jdoe@example.com', 1]);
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

it('an X-ray structure that another program put into a section not shown here yet stays in it', async () => {
  const { p, f } = await openProject(), a = p.compounds[0], x = await p.addSection('xray', 'X-ray');
  x.data.compound = a.id;
  await p.saveSection(x);
  await p.setXrayUnderCompound(x.id, true);
  await elsewhere(f, (o) => { o.anchored = false; }, `${x.folder}/section.json`);
  // (its sections as IDs alone, as another program can write them)
  await elsewhere(f, (o) => { (o.section_tree as unknown[]).push({ id: 's-new00001', children: [x.id] }); });
  await p.changeSection(x, ['caption'], () => { x.data.caption = 'Made up'; });
  await p.saveSettings();
  expect((json(f).section_tree as Json[]).find((n) => n.id === 's-new00001')?.children).toMatchObject([{ id: x.id }]);
});
