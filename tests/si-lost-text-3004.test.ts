// @vitest-environment jsdom
//
// Text typed on an SI page with saves of its own (front matter, a table, a figure, an attachment, a scheme, a crystal structure, spectra) that
// can't be saved as its tab, or only its page, is left: the message has the text (coordinators #3004). Text only: no chemistry values.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SiProject, SiScheme } from '../src/si/project';
import { spectrumItems } from '../src/si/spectra';
import type { SiMode } from '../src/ui/si-mode';
import type { SiRichBox } from '../src/ui/si-rich';
import { refusalsOf } from '../src/ui/si-typed';
import { decode, flashes, makeMode, modalWindows, openProject, show, tabOf, tick } from './review-batch06-helpers';
import './doc-mode-harness';

beforeAll(modalWindows);
const alerts: string[] = [];
beforeEach(() => { document.body.innerHTML = ''; flashes.length = 0; alerts.length = 0; });
const settle = async (): Promise<void> => { for (let i = 0; i < 12; i++) await tick(); };

type Boxed = { boxes: SiRichBox[] };
type Inside = Boxed & { pick: { kind: string; id?: string; section?: string }; shownKey: string; refresh(): void; front: Boxed; tables: (Boxed & { captionBox: SiRichBox; noteBox: SiRichBox })[]; figures: { captionBox: SiRichBox }[]; schemePage: Boxed; xrayPage: Boxed };
type World = Awaited<ReturnType<typeof world>>;

const CIF = 'data_example\n_cell_length_a 5\n_cell_length_b 6\n_cell_length_c 7\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\n_symmetry_space_group_name_H-M \'P 1\'\nloop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\nC1 C 0.1 0.1 0.1\nC2 C 0.3 0.1 0.1\n';

async function world() {
  const one = await openProject('Example'), two = await openProject('Other'), told: SiProject[] = [];
  const { p } = one, text = await p.addSection('text', 'Methods'), file = await p.addSection('file', 'Report'), xray = await p.addSection('xray', 'Crystal'), data = await p.addSection('data', 'Products');
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='), (c) => c.charCodeAt(0));
  await p.addTextTable(text, { id: 'T1', header_rows: 0, columns: [], rows: [[{ text: 'A' }, { text: 'B' }]], footnotes: [] });
  await p.writeSectionText(text, `Words.\n!table{T1}\n!figure{${await p.addTextFigure(text, png, 'png')}}`);
  const scheme = await p.addScheme(data.id);
  await p.attachSectionFile(xray, 'example.cif', new TextEncoder().encode(CIF));
  xray.data.caption = 'As it was.';
  await p.saveSection(xray);
  const c = p.compounds.find((x) => spectrumItems(x).length)!;
  const mode = makeMode({ notAll: (x: SiProject) => { told.push(x); }, tell: (m: string) => { alerts.push(m); } }) as SiMode, tabs = [tabOf(p, 1), tabOf(two.p, 2)];
  const disk = { isFull: false };
  for (const f of ['writeText', 'writeBytes'] as const) {
    const real = (p.folder as unknown as Record<string, (...a: unknown[]) => Promise<void>>)[f].bind(p.folder);
    vi.spyOn(p.folder as never, f as never).mockImplementation((async (...a: unknown[]) => { if (disk.isFull) throw new Error('The disk is full.'); await real(...a); }) as never);
  }
  const inside = mode as unknown as Inside;
  const go = async (pick: Inside['pick']): Promise<void> => { inside.pick = pick; inside.shownKey = ''; inside.refresh(); await settle();
    if (pick.id === text.id) await vi.waitFor(() => { if (!inside.figures[0]?.captionBox || !inside.tables[0]?.boxes.length) throw new Error('not drawn yet'); });
    if (pick.id === xray.id) await vi.waitFor(() => { if (!inside.xrayPage?.boxes.length || !document.querySelector('.si-xray-value')) throw new Error('not drawn yet'); });
  };
  show(mode, tabs[0]);
  await settle();
  return { one, p, mode, inside, tabs, told, disk, go, c, ids: { text: text.id, file: file.id, xray: xray.id, scheme: scheme.id, spectra: data.id } };
}

const rich = (box: SiRichBox, text: string): void => { const knew = [...box.knew]; box.set(text); box.knew = knew; box.unsaved(); };
const keyed = (input: HTMLInputElement, text: string): void => { input.value = text; input.dispatchEvent(new Event('input', { bubbles: true })); };
const plain = (at: string, text: string): void => {
  const input = [...document.querySelectorAll<HTMLInputElement>('input')].find((x) => x.matches(at) || x.closest('label')?.textContent?.trim().startsWith(at))!;
  input.focus(); keyed(input, text);
};
/** Each box: the page it is on, and how it is typed in. */
const BOXES: [string, (w: World) => Inside['pick'], (w: World, text: string) => void][] = [
  ['the project title', () => ({ kind: 'project' }), (_, t) => plain('.si-front-title, [aria-label="Title"]', t)],
  ['the cover page’s extra text', () => ({ kind: 'project' }), (w, t) => rich(w.inside.front.boxes[0], t)],
  ['a table’s cell', (w) => ({ kind: 'section', id: w.ids.text }), (w, t) => rich(w.inside.tables[0].boxes[1], t)],
  ['a table’s caption', (w) => ({ kind: 'section', id: w.ids.text }), (w, t) => rich(w.inside.tables[0].captionBox, t)],
  ['a table’s footnotes', (w) => ({ kind: 'section', id: w.ids.text }), (w, t) => rich(w.inside.tables[0].noteBox, t)],
  ['a table’s label', (w) => ({ kind: 'section', id: w.ids.text }), (w, t) => keyed((w.inside.tables[0] as unknown as { labelBox: HTMLInputElement }).labelBox, t)],
  ['a figure’s caption', (w) => ({ kind: 'section', id: w.ids.text }), (w, t) => rich(w.inside.figures[0].captionBox, t)],
  ['a figure’s label', (w) => ({ kind: 'section', id: w.ids.text }), (w, t) => keyed((w.inside.figures[0] as unknown as { labelBox: HTMLInputElement }).labelBox, t)],
  ['an attachment’s heading', (w) => ({ kind: 'section', id: w.ids.file }), (_, t) => plain('.si-attach-fields input', t)],
  ['a scheme’s name', (w) => ({ kind: 'scheme', id: w.ids.scheme }), (_, t) => plain('[aria-label="Scheme name"]', t)],
  ['a scheme’s conditions', (w) => ({ kind: 'scheme', id: w.ids.scheme }), (w, t) => rich(w.inside.schemePage.boxes[0], t)],
  ['a crystal structure’s caption', (w) => ({ kind: 'section', id: w.ids.xray }), (w, t) => rich(w.inside.xrayPage.boxes[0], t)],
  ['a crystal structure’s value', (w) => ({ kind: 'section', id: w.ids.xray }), (_, t) => plain('.si-xray-value', t)],
  ['a spectrum’s header line', (w) => ({ kind: 'spectra', id: w.c.id, section: w.ids.spectra }), (_, t) => plain('.si-spectra-text input', t)],
];
const TYPED = 'Typed just now';

describe('text typed on a page with saves of its own, that can’t be saved as the page is left', () => {
  for (const [name, page, type] of BOXES) for (const how of ['its tab', 'only its page'] as const) it(`is given back: ${name}, ${how} left`, async () => {
    const w = await world();
    await w.go(page(w));
    type(w, TYPED);
    w.disk.isFull = true;
    if (how === 'its tab') show(w.mode, w.tabs[1]); else await w.go({ kind: 'references' });
    await settle();
    expect([alerts.length, alerts.join().includes(`“${TYPED}” could not be saved in the project`), w.told.includes(w.p)]).toEqual([1, true, true]);
  });
  for (const [name, page, type] of BOXES) it(`says nothing while its page is there, nor once it is saved: ${name}`, async () => {
    const w = await world();
    await w.go(page(w));
    type(w, TYPED);
    w.disk.isFull = true;
    await w.mode.saved(w.p); await settle();
    // (a crystal structure's value, a spectrum's settings: drawn again with what is saved, so the text is on the page no more)
    const isDrawnAgain = /’s value$|spectrum/.test(name);
    expect(alerts.splice(0).map((m) => m.includes(`“${TYPED}”`))).toEqual(isDrawnAgain ? [true] : []);
    expect(flashes.join()).toContain('The disk is full.');
    w.disk.isFull = false;
    type(w, TYPED);
    await w.mode.saved(w.p); await settle();
    show(w.mode, w.tabs[1]); await settle();
    expect([alerts, [...w.one.f.files.keys()].some((k) => /\.(json|txt|md)$/.test(k) && decode(w.one.f, k).includes(TYPED))]).toEqual([[], true]);
  });
  it('is given back in one message, when several were typed', async () => {
    const w = await world();
    await w.go({ kind: 'section', id: w.ids.text });
    const [t] = w.inside.tables;
    rich(t.boxes[0], 'First cell'); rich(t.boxes[1], 'Second cell'); rich(w.inside.figures[0].captionBox, 'A caption');
    w.disk.isFull = true;
    show(w.mode, w.tabs[1]); await settle();
    expect([alerts.length, ...['First cell', 'Second cell', 'A caption'].map((x) => alerts[0]?.includes(`“${x}”`))]).toEqual([1, true, true, true]);
  });
  it('goes with Don’t Save', async () => {
    const w = await world();
    await w.go({ kind: 'section', id: w.ids.text });
    rich(w.inside.tables[0].boxes[0], TYPED);
    w.disk.isFull = true;
    w.mode.dropHeld(w.p);
    show(w.mode, w.tabs[1]); await settle();
    expect(alerts).toEqual([]);
  });
  /** Another program puts its own text where `text` is, in whichever file holds it. */
  const changed = (w: World, text: string): void => {
    const key = [...w.one.f.files.keys()].find((k) => /\.(json|txt|md)$/.test(k) && decode(w.one.f, k).includes(text))!;
    w.one.f.files.set(key, new TextEncoder().encode(decode(w.one.f, key).replace(text, 'Theirs')));
  };
  const box = (name: string): (typeof BOXES)[number] => BOXES.find(([n]) => n === name)!;
  for (const name of ['the project title', 'a figure’s label', 'an attachment’s heading', 'a scheme’s name', 'a crystal structure’s caption', 'a spectrum’s header line']) it(`is given back when another program changed it as its page was left: ${name}`, async () => {
    const w = await world(), [, page, type] = box(name);
    await w.go(page(w));
    type(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    await w.go(page(w));
    type(w, TYPED); changed(w, 'As first saved');
    show(w.mode, w.tabs[1]); await settle();
    expect([alerts.length, alerts.join().includes(`“${TYPED}” was not saved, because another program changed the same thing`)]).toEqual([1, true]);
  });
  for (const pick of ['Cancel', 'Keep Mine']) it(`asked about as its page was left, is given back or saved: ${pick}`, async () => {
    const w = await world(), [, page, type] = box('the cover page’s extra text');
    await w.go(page(w));
    type(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    type(w, TYPED); changed(w, 'As first saved');
    await w.go({ kind: 'references' });
    [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')].find((b) => b.textContent === pick)!.click();
    await settle();
    const isSaved = [...w.one.f.files.keys()].some((k) => k.startsWith('front/') && decode(w.one.f, k).includes(TYPED));
    expect([alerts.length, alerts.join().includes(`“${TYPED}”`), isSaved]).toEqual(pick === 'Cancel' ? [1, true, false] : [0, false, true]);
  });

  const isInFile = (w: World, text: string): boolean => [...w.one.f.files.keys()].some((k) => /\.(json|txt|md)$/.test(k) && !k.includes('history') && decode(w.one.f, k).includes(text));
  const press = async (label: string): Promise<void> => { [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')].find((b) => b.textContent === label)!.click(); await settle(); };

  it('says nothing of the cells of a table saved before', async () => {
    const w = await world();
    await w.go({ kind: 'section', id: w.ids.text });
    const cells = w.inside.tables[0].boxes;
    for (const x of ['Saved cell', 'Saved again']) { rich(cells[0], x); await w.mode.saved(w.p); await settle(); }
    rich(cells[1], TYPED);
    w.disk.isFull = true;
    show(w.mode, w.tabs[1]); await settle();
    expect([alerts.length, alerts.join().includes(TYPED), alerts.join().includes('Saved')]).toEqual([1, true, false]);
  });
  it('says nothing of a cell that the next save took along', async () => {
    const w = await world();
    await w.go({ kind: 'section', id: w.ids.text });
    const cells = w.inside.tables[0].boxes, folder = w.p.folder as unknown as { writeText: (...a: unknown[]) => Promise<void> }, real = folder.writeText;
    let fails = 1;
    folder.writeText = async (...a) => { if (String(a[0]).includes('T1') && fails-- > 0) throw new Error('The file is busy.'); await real(...a); };
    rich(cells[0], 'First cell'); cells[0].commit(); rich(cells[1], 'Second cell');
    show(w.mode, w.tabs[1]); await settle();
    expect([alerts, isInFile(w, 'First cell'), isInFile(w, 'Second cell'), fails < 0]).toEqual([[], true, true, true]);
  });
  it('is given back once, when it could not be saved before its page was left either', async () => {
    const w = await world();
    await w.go({ kind: 'section', id: w.ids.text });
    rich(w.inside.tables[0].boxes[0], TYPED);
    w.disk.isFull = true;
    await w.mode.saved(w.p); await settle();
    show(w.mode, w.tabs[1]); await settle();
    expect(alerts.length).toBe(1);
  });
  it('is given back in one message: a scheme’s name and conditions, its structures not readable either', async () => {
    const w = await world();
    await w.go({ kind: 'scheme', id: w.ids.scheme });
    plain('[aria-label="Scheme name"]', 'A name'); rich(w.inside.schemePage.boxes[0], 'Some conditions');
    vi.spyOn(w.inside.schemePage as never, 'drawPreview' as never).mockImplementation((async () => { await tick(); throw new Error('The drive is away.'); }) as never);
    w.disk.isFull = true;
    show(w.mode, w.tabs[1]); await settle();
    expect([alerts.length, alerts[0]?.includes('“A name”'), alerts[0]?.includes('“Some conditions”')]).toEqual([1, true, true]);
  });
  for (const name of ['the project title', 'a figure’s label', 'an attachment’s heading', 'a scheme’s name', 'a scheme’s conditions', 'a crystal structure’s caption', 'a spectrum’s header line']) it(`is given back, when refused before its page was left, and ${/attachment|crystal/.test(name) ? 'never saved over the other program’s' : 'not saved'}: ${name}`, async () => {
    const w = await world(), [, page, type] = box(name);
    await w.go(page(w));
    type(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    await w.go(page(w));
    type(w, TYPED); changed(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    show(w.mode, w.tabs[1]); await settle();
    expect([alerts.filter((m) => m.includes(`“${TYPED}” was not saved, because another program`)).length, alerts.length, isInFile(w, 'Theirs')]).toEqual([1, 1, true]);
  });
  for (const pick of ['Cancel', 'Keep Mine']) it(`is given back only once answered, its page drawn again while it is asked about: ${pick}`, async () => {
    const w = await world(), [, page, type] = box('a figure’s caption');
    await w.go(page(w));
    type(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    type(w, TYPED); changed(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    await w.go(page(w));
    expect(alerts).toEqual([]);
    await press(pick);
    expect([alerts.length, isInFile(w, TYPED)]).toEqual(pick === 'Cancel' ? [1, false] : [0, true]);
  });
  it('says nothing of the boxes saved beside the one refused, though kept in another form', async () => {
    const w = await world(), s = w.p.settings as Record<string, unknown>;
    s.title = 'As first saved'; s.authors = [{ name: 'Researcher', affiliations: [] }];
    await w.p.saveSettings();
    await w.go({ kind: 'project' });
    plain('.si-front-title', TYPED); plain('.si-front-marks', 'a, b'); changed(w, 'As first saved');
    await w.go({ kind: 'references' });
    expect([alerts.length, alerts.join().includes(TYPED), alerts.join().includes('a, b'), (w.p.settings as { authors: { affiliations: unknown }[] }).authors[0].affiliations]).toEqual([1, true, false, ['a', 'b']]);
  });
  it('is given back whole, however long', async () => {
    const w = await world(), copied: string[] = [];
    (w.mode as unknown as { host: { copyRich: (t: string) => Promise<void> } }).host.copyRich = async (t) => { copied.push(t); };
    await w.go({ kind: 'section', id: w.ids.text });
    const long = `${'word '.repeat(700)}the end`;
    rich(w.inside.tables[0].noteBox, long);
    w.disk.isFull = true;
    show(w.mode, w.tabs[1]); await settle();
    await press('Copy Text');
    expect([alerts, copied]).toEqual([[], [long]]);
  });

  /** The next `n` writes of a file with `part` in its path fail. */
  const failing = (w: World, part: string, n: number): void => {
    const folder = w.p.folder as unknown as { writeText: (...a: unknown[]) => Promise<void> }, real = folder.writeText;
    folder.writeText = async (...a) => { if (String(a[0]).includes(part) && n-- > 0) throw new Error('The file is busy.'); await real(...a); };
  };
  /** The box typed in saves what it holds, as after a pause in the typing. */
  const paused = (w: World): void => { void w.mode.commitAll(); };
  const TEXTS = BOXES.filter(([n]) => !/’s value$|spectrum/.test(n));
  for (const [name, page, type] of TEXTS) it(`says nothing of a text that a newer one took the place of: ${name}`, async () => {
    const w = await world();
    await w.go(page(w));
    failing(w, '', 1);
    type(w, 'First one'); paused(w); await tick();
    type(w, 'Second one');
    show(w.mode, w.tabs[1]); await settle();
    expect([alerts, isInFile(w, 'Second one')]).toEqual([[], true]);
  });
  for (const [name, page, type] of BOXES) it(`gives back only the newest of what was typed there: ${name}`, async () => {
    const w = await world();
    await w.go(page(w));
    w.disk.isFull = true;
    for (const x of ['Yie', 'Yield', TYPED]) { type(w, x); paused(w); }
    show(w.mode, w.tabs[1]); await settle();
    expect([alerts.length, alerts.join().includes(`“${TYPED}”`), alerts.join().includes('“Yie')]).toEqual([1, true, false]);
  });
  for (const [name, page, type] of TEXTS) it(`says nothing of a box put back to what is saved: ${name}`, async () => {
    const w = await world();
    await w.go(page(w));
    type(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    w.disk.isFull = true;
    type(w, TYPED); await w.mode.saved(w.p); await settle();
    type(w, 'As first saved');
    show(w.mode, w.tabs[1]); await settle();
    expect(alerts).toEqual([]);
  });
  for (const name of ['a figure’s label', 'an attachment’s heading', 'a scheme’s name', 'a scheme’s conditions', 'a crystal structure’s caption', 'a crystal structure’s value', 'a spectrum’s header line']) it(`two saves on their way both leave another program’s change, and the newest text is given back: ${name}`, async () => {
    const w = await world(), [, page, type] = box(name);
    await w.go(page(w));
    type(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    await w.go(page(w));
    changed(w, 'As first saved');
    type(w, 'Second one'); paused(w);
    type(w, 'Third one');
    show(w.mode, w.tabs[1]); await settle();
    expect([alerts.length, alerts.join().includes('“Third one” was not saved, because another program'), isInFile(w, 'Theirs'), isInFile(w, 'Third one')]).toEqual([1, true, true, false]);
  });
  it('is given back when its figure was drawn again after it was refused', async () => {
    const w = await world(), [, page, type] = box('a figure’s label');
    await w.go(page(w));
    type(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    type(w, TYPED); changed(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    (w.inside.figures[0] as unknown as { refresh(): void }).refresh();
    show(w.mode, w.tabs[1]); await settle();
    expect([alerts.length, alerts.join().includes(`“${TYPED}” was not saved`)]).toEqual([1, true]);
  });
  it('says nothing while the page drawn again has it in its box', async () => {
    const w = await world(), [, page, type] = box('an attachment’s heading');
    await w.go(page(w));
    type(w, TYPED);
    w.disk.isFull = true;
    await w.mode.saved(w.p);
    await w.go(page(w));
    const input = document.querySelector<HTMLInputElement>('.si-attach-fields input')!;
    expect(alerts.length).toBe(input.value === TYPED ? 0 : 1);
  });

  /** The project's changes wait until this is called. */
  const held = (w: World): (() => void) => { let go = (): void => {}; void (w.mode as unknown as { change(p: SiProject, l: string, f: () => Promise<void>): Promise<void> }).change(w.p, 'Edit', () => new Promise<void>((r) => { go = r; })); return () => go(); };
  /** The boxes that save in the project's queue: a save of one can be on its way while its page is drawn again. */
  const QUEUED = ['an attachment’s heading', 'a scheme’s name', 'a scheme’s conditions', 'a crystal structure’s caption', 'a crystal structure’s value', 'a spectrum’s header line'];
  for (const name of QUEUED) it(`a save on its way as its page was left, and one from that page shown again, both leave another program’s change: ${name}`, async () => {
    const w = await world(), [, page, type] = box(name);
    await w.go(page(w));
    type(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    await w.go(page(w));
    changed(w, 'As first saved');
    const release = held(w); await tick();
    type(w, 'Second one'); paused(w);
    await w.go({ kind: 'references' });
    await w.go(page(w));
    type(w, 'Third one'); paused(w);
    release(); await settle();
    show(w.mode, w.tabs[1]); await settle();
    expect([isInFile(w, 'Theirs'), isInFile(w, 'Third one'), alerts.filter((m) => m.includes('“Third one” was not saved')).length]).toEqual([true, false, 1]);
  });
  /** As a person types on in the box with the text `was` in it. */
  const typeOn = (was: string, text: string): void => {
    for (const x of document.querySelectorAll<HTMLInputElement>('[data-si-typed]')) {
      if (x.value === was) keyed(x, text);
      else if (x.classList.contains('si-rich') && x.textContent === was) { x.textContent = text; x.dispatchEvent(new Event('input', { bubbles: true })); }
    }
  };
  for (const name of QUEUED) it(`is given back when a key was typed and deleted while it was being saved: ${name}`, async () => {
    const w = await world(), [, page, type] = box(name);
    await w.go(page(w));
    const release = held(w); await tick();
    type(w, TYPED); paused(w);
    typeOn(TYPED, `${TYPED}x`); typeOn(`${TYPED}x`, TYPED);
    w.disk.isFull = true;
    show(w.mode, w.tabs[1]);
    release(); await settle();
    expect([alerts.length, alerts.join().includes(`“${TYPED}”`)]).toEqual([1, true]);
  });
  for (const name of QUEUED) for (const how of ['its tab', 'only its page'] as const) it(`is given back when typed while the save before it was being refused, and never saved over the other program’s: ${name}, ${how} left`, async () => {
    const w = await world(), [, page, type] = box(name), more = `${TYPED} and more`;
    await w.go(page(w));
    type(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    await w.go(page(w));
    changed(w, 'As first saved');
    const release = held(w); await tick();
    type(w, TYPED); paused(w);
    typeOn(TYPED, more);
    release(); await settle();
    if (how === 'its tab') show(w.mode, w.tabs[1]); else await w.go({ kind: 'references' });
    await settle();
    expect([isInFile(w, 'Theirs'), isInFile(w, more), alerts.length, alerts.join().includes(`“${more}” was not saved, because another program`)]).toEqual([true, false, 1, true]);
  });
  it('the width of a crystal structure’s table typed while the one before it was being refused is not saved over the other program’s', async () => {
    const w = await world(), at = '[data-si-typed$="/width"]';
    w.p.sections.find((x) => x.id === w.ids.xray)!.data.table_width = 41;
    await w.p.saveSection(w.p.sections.find((x) => x.id === w.ids.xray)!);
    await w.go({ kind: 'section', id: w.ids.xray });
    const file = [...w.one.f.files.keys()].find((k) => k.endsWith('section.json') && /"table_width": 41/.test(decode(w.one.f, k)))!;
    w.one.f.files.set(file, new TextEncoder().encode(decode(w.one.f, file).replace('"table_width": 41', '"table_width": 33')));
    const release = held(w); await tick();
    plain(at, '50'); paused(w); plain(at, '60');
    release(); await settle();
    show(w.mode, w.tabs[1]); await settle();
    expect([/"table_width": (\d+)/.exec(decode(w.one.f, file))?.[1], alerts.length, alerts.join().includes('“60” was not saved, because another program')]).toEqual(['33', 1, true]);
  });
  it('an attachment’s heading typed on its page shown again, while the one before it was being refused, is given back', async () => {
    const w = await world(), [, page, type] = box('an attachment’s heading');
    await w.go(page(w));
    type(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    await w.go(page(w));
    changed(w, 'As first saved');
    const release = held(w); await tick();
    type(w, 'Second one'); paused(w);
    await w.go({ kind: 'references' });
    await w.go(page(w));
    type(w, 'Third one');
    release(); await settle();
    show(w.mode, w.tabs[1]); await settle();
    expect([isInFile(w, 'Theirs'), isInFile(w, 'Third one'), alerts.length, alerts.join().includes('“Third one” was not saved')]).toEqual([true, false, 1, true]);
  });
  it('says “were” of two texts another program changed too', async () => {
    const w = await world();
    (w.mode as unknown as { giveBackTexts(t: { text: string; name: string; isTheirs: boolean }[]): void }).giveBackTexts([{ text: 'One', name: '', isTheirs: true }, { text: 'Two', name: '', isTheirs: true }]);
    expect(alerts).toEqual([expect.stringContaining('“One”, “Two” were not saved, because')]);
  });
  it('the spacing of the cover page, on the ribbon: says nothing while it is in its box, and is given back once', async () => {
    const w = await world();
    await w.go({ kind: 'project' });
    const input = (): HTMLInputElement => document.querySelector<HTMLInputElement>('.si-cover-spacing input')!;
    w.disk.isFull = true;
    keyed(input(), '41'); paused(w); await settle();
    for (let i = 0; i < 3; i++) await w.go({ kind: 'project' });
    expect([alerts, input().value]).toEqual([[], '41']);
    await w.go({ kind: 'references' });
    expect([alerts.length, alerts.join().includes('“41”')]).toEqual([1, true]);
  });
  it('is given back for a table and a figure that share an ID', async () => {
    const w = await world();
    await w.go({ kind: 'section', id: w.ids.text });
    const [table] = w.inside.tables as unknown as { labelBox: HTMLInputElement }[], [figure] = w.inside.figures as unknown as { id: string; labelBox: HTMLInputElement }[];
    figure.id = 'T1';
    w.disk.isFull = true;
    keyed(table.labelBox, 'Of the table'); keyed(figure.labelBox, 'Of the figure');
    show(w.mode, w.tabs[1]); await settle();
    expect([alerts.length, alerts.join().includes('“Of the table”'), alerts.join().includes('“Of the figure”')]).toEqual([1, true, true]);
  });
  it('is shown as it was typed, without the markup it is kept in', async () => {
    const w = await world();
    await w.go({ kind: 'section', id: w.ids.text });
    rich(w.inside.tables[0].boxes[0], 'H_{2}O and *more*');
    w.disk.isFull = true;
    show(w.mode, w.tabs[1]); await settle();
    expect(alerts.join()).toContain('“H2O and more”');
  });

  for (const pick of ['Cancel', 'Use the Other Version', 'Keep Mine']) it(`asked about as its tab was left, the answer stays when the tab shows again: ${pick}`, async () => {
    const w = await world(), [, page, type] = box('a figure’s caption');
    await w.go(page(w));
    type(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    type(w, TYPED); changed(w, 'As first saved');
    w.mode.show(null); await settle();
    await press(pick);
    show(w.mode, w.tabs[0]); await settle(); await w.go({ kind: 'references' });
    expect([alerts.length, isInFile(w, 'Theirs'), isInFile(w, TYPED), document.querySelector('dialog[open]')]).toEqual([pick === 'Use the Other Version' ? 0 : 1, true, false, null]);
  });
  it('a click in a Label box keeps the keys there', async () => {
    const w = await world();
    await w.go({ kind: 'section', id: w.ids.text });
    for (const x of [w.inside.tables[0], w.inside.figures[0], w.inside.tables[0]] as unknown as { labelBox: HTMLInputElement }[]) {
      x.labelBox.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); x.labelBox.focus();
      expect(document.activeElement).toBe(x.labelBox);
    }
  });
  it('the spacing boxes stay on the ribbon while another card of the page is used', async () => {
    const w = await world();
    await w.go({ kind: 'project' });
    const n = (): number => document.querySelectorAll('.si-cover-spacing input').length, first = n();
    for (const x of document.querySelectorAll<HTMLElement>('.si-front .si-card')) x.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect([first > 0, n()]).toEqual([true, first]);
  });
  for (const name of ['a scheme’s name', 'a crystal structure’s value', 'an attachment’s heading', 'a spectrum’s header line']) it(`refused, is not saved over another program’s change by its page drawn again with the keys still in the box: ${name}`, async () => {
    const w = await world(), [, page, type] = box(name);
    await w.go(page(w));
    type(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    await w.go(page(w));
    type(w, TYPED); changed(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    await w.go(page(w));
    await w.mode.saved(w.p); await settle();
    show(w.mode, w.tabs[1]); await settle();
    expect([isInFile(w, 'Theirs'), isInFile(w, TYPED), alerts.filter((m) => m.includes(`“${TYPED}” was not saved`)).length]).toEqual([true, false, 1]);
  });
  it('a crystal structure opened again with a refused value on its way does not save it with the next change', async () => {
    const w = await world(), [, page] = box('a crystal structure’s value'), caption = box('a crystal structure’s caption')[2];
    await w.go(page(w));
    plain('.si-xray-value', 'As first saved');
    await w.mode.saved(w.p); await settle();
    await w.go(page(w));
    changed(w, 'As first saved');
    const release = held(w); await tick();
    plain('.si-xray-value', 'Second one'); paused(w);
    await w.go({ kind: 'references' });
    await w.go(page(w));
    const other = document.querySelectorAll<HTMLInputElement>('.si-xray-value')[1];
    keyed(other, 'Another value'); other.dispatchEvent(new Event('change', { bubbles: true }));
    release(); await settle();
    caption(w, 'A caption'); await w.mode.saved(w.p); await settle();
    expect([isInFile(w, 'Theirs'), isInFile(w, 'Second one'), isInFile(w, 'A caption')]).toEqual([true, false, true]);
  });
  it('a crystal structure’s value typed during the save of another change of its page does not go over another program’s value', async () => {
    const w = await world(), [, page] = box('a crystal structure’s value');
    await w.go(page(w));
    plain('.si-xray-value', 'As first saved');
    await w.mode.saved(w.p); await settle();
    await w.go(page(w));
    const release = held(w), print = [...document.querySelectorAll<HTMLLabelElement>('label')].find((x) => x.textContent === 'Print the table')!.querySelector('input')!;
    print.checked = false; print.dispatchEvent(new Event('change', { bubbles: true }));
    await w.go({ kind: 'references' });
    await w.go(page(w));
    changed(w, 'As first saved');
    plain('.si-xray-value', TYPED); paused(w);
    (document.activeElement as HTMLElement).dispatchEvent(new Event('change', { bubbles: true }));
    release(); await w.mode.saved(w.p); await settle();
    const file = () => [isInFile(w, 'Theirs'), isInFile(w, TYPED), isInFile(w, '"table": false')];
    expect(file()).toEqual([true, false, true]);
    // (typed once more, it replaces the other)
    await w.go(page(w));
    plain('.si-xray-value', TYPED);
    (document.activeElement as HTMLElement).dispatchEvent(new Event('change', { bubbles: true }));
    await w.mode.saved(w.p); await settle();
    expect(file()).toEqual([false, true, true]);
  });
  // (the save of something else of the same file brings another program's change in: what was typed before that is over was typed without having seen it)
  const other = (w: World, name: string): Promise<void> => {
    const { p } = w, edit = { notes: 'Another' };
    if (name.includes('spectrum')) return p.saveCompound(Object.assign(w.c, { data: Object.assign(w.c.data, edit) }));
    if (name.includes('scheme')) { const k = p.section(w.ids.spectra).items.find((x) => x.id === w.ids.scheme) as SiScheme; Object.assign(k.data, edit); return p.saveScheme(k); }
    const s = p.section(name.includes('crystal') ? w.ids.xray : w.ids.file);
    return p.saveSection(Object.assign(s, { data: Object.assign(s.data, edit) }));
  };
  for (const name of ['an attachment’s heading', 'a scheme’s name', 'a scheme’s conditions', 'a spectrum’s header line']) it(`typed while something else of its file is saved, does not go over another program’s change that came in with it: ${name}`, async () => {
    const w = await world(), [, page, type] = box(name);
    await w.go(page(w));
    type(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    await w.go(page(w));
    changed(w, 'As first saved');
    const release = held(w); await tick();
    void (w.mode as unknown as { change(p: SiProject, l: string, f: () => Promise<void>): Promise<void> }).change(w.p, 'Edit', () => other(w, name));
    type(w, TYPED); paused(w);
    release(); await w.mode.saved(w.p); await settle();
    expect([isInFile(w, 'Theirs'), isInFile(w, TYPED), flashes.some((m) => m.includes('Another program changed the same thing'))]).toEqual([true, false, true]);
    // (typed once more, it replaces the other)
    await w.go({ kind: 'references' }); await w.go(page(w));
    type(w, TYPED);
    await w.mode.saved(w.p); await settle();
    expect([isInFile(w, 'Theirs'), isInFile(w, TYPED)]).toEqual([false, true]);
  });
  /** Two values of a crystal structure's table, as they were first saved; its boxes drawn again. */
  const values = async (w: World): Promise<(n: number, text: string) => void> => {
    const put = (n: number, text: string): void => { const b = document.querySelectorAll<HTMLInputElement>('.si-xray-value')[n]; b.focus(); keyed(b, text); b.dispatchEvent(new Event('change', { bubbles: true })); };
    await w.go({ kind: 'section', id: w.ids.xray });
    for (const [n, text] of ['First value', 'Second value'].entries()) { put(n, text); await w.mode.saved(w.p); await settle(); }
    await w.go({ kind: 'references' }); await w.go({ kind: 'section', id: w.ids.xray });
    return put;
  };
  it('a spectrum’s header line typed after another program’s change of its compound came in, on the page as it was, is given back, and saved when typed again', async () => {
    const w = await world(), [, page, type] = box('a spectrum’s header line');
    await w.go(page(w));
    type(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    // (that program changes something else of the same spectrum: its entry in memory is then a new one)
    const key = [...w.one.f.files.keys()].find((k) => k.endsWith('.json') && decode(w.one.f, k).includes('As first saved'))!, now = JSON.parse(decode(w.one.f, key)) as Record<string, unknown>;
    JSON.stringify(now, (_, v: unknown) => { const x = v as Record<string, unknown> | null; if (x && typeof x === 'object' && x.title === 'As first saved') x.struct_caption = 'Theirs'; return v; });
    w.one.f.files.set(key, new TextEncoder().encode(JSON.stringify(now)));
    await other(w, 'a spectrum’s header line');
    type(w, TYPED);
    await w.mode.saved(w.p); await settle();
    expect([isInFile(w, 'Theirs'), isInFile(w, TYPED), alerts.filter((m) => m.includes(TYPED)).length]).toEqual([true, false, 1]);
    type(w, 'Typed again');
    await w.mode.saved(w.p); await settle();
    expect([isInFile(w, 'Theirs'), isInFile(w, 'Typed again')]).toEqual([true, true]);
  });
  it('a value typed after another one of its table, still being saved, does not go over another program’s', async () => {
    const w = await world(), put = await values(w);
    changed(w, 'First value');
    const release = held(w); await tick();
    put(1, 'Mine two'); put(0, TYPED);
    release(); await w.mode.saved(w.p); await settle();
    expect(['Theirs', 'Mine two', TYPED].map((x) => isInFile(w, x))).toEqual([true, true, false]);
  });
  it('a value typed while another program changed a different one of its table is saved beside it', async () => {
    const w = await world(), put = await values(w);
    changed(w, 'Second value');
    const release = held(w); await tick();
    void (w.mode as unknown as { change(p: SiProject, l: string, f: () => Promise<void>): Promise<void> }).change(w.p, 'Edit', () => other(w, 'a crystal structure’s value'));
    put(0, TYPED);
    release(); await w.mode.saved(w.p); await settle();
    expect([isInFile(w, 'Theirs'), isInFile(w, TYPED), alerts]).toEqual([true, true, []]);
  });
  it('a figure’s caption typed while its label is saved does not go over another program’s', async () => {
    const w = await world(), caption = box('a figure’s caption')[2], [, page, label] = box('a figure’s label');
    await w.go(page(w));
    caption(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    await w.go(page(w));
    changed(w, 'As first saved');
    const real = w.p.folder.writeText.bind(w.p.folder);
    let release = (): void => {};
    vi.spyOn(w.p.folder, 'writeText').mockImplementationOnce(async (...a) => { await new Promise<void>((r) => { release = r; }); await real(...a); });
    label(w, 'A label'); paused(w); await settle();
    caption(w, TYPED); w.inside.figures[0].captionBox.el.dispatchEvent(new Event('input', { bubbles: true }));
    paused(w); await settle();
    release(); await settle();
    expect([isInFile(w, 'Theirs'), isInFile(w, 'A label'), isInFile(w, TYPED)]).toEqual([true, true, false]);
  });
  it('a figure’s label begun before another program’s comes in, and left after that, does not go over it', async () => {
    const w = await world(), [, page, label] = box('a figure’s label'), { p } = w, s = p.section(w.ids.text);
    await w.go(page(w));
    label(w, 'As first saved');
    await w.mode.saved(p); await settle();
    changed(w, 'As first saved');
    label(w, TYPED);
    await p.saveSection(Object.assign(s, { data: Object.assign(s.data, { notes: 'Another' }) }));
    paused(w); await settle();
    expect([isInFile(w, 'Theirs'), isInFile(w, TYPED), flashes.some((m) => m.includes('Another program changed the same thing'))]).toEqual([true, false, true]);
  });
  it('a figure’s label typed over another program’s that the page shows goes in', async () => {
    const w = await world(), [, page, label] = box('a figure’s label');
    await w.go(page(w));
    label(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    changed(w, 'As first saved');
    await (w.inside.figures[0] as unknown as { setWidth(cm: number): Promise<void> }).setWidth(5); await settle();
    await vi.waitFor(() => { if ((w.inside.figures[0] as unknown as { labelBox: HTMLInputElement } | undefined)?.labelBox.value !== 'Theirs') throw new Error('not drawn yet'); });
    label(w, TYPED);
    await w.mode.saved(w.p); await settle();
    expect([isInFile(w, 'Theirs'), isInFile(w, TYPED)]).toEqual([false, true]);
  });
  it('a caption typed on in after another program’s comes in, which its box does not show, does not go over it', async () => {
    const w = await world(), [, page, type] = box('a crystal structure’s caption');
    await w.go(page(w));
    type(w, 'As first saved');
    await w.mode.saved(w.p); await settle();
    changed(w, 'As first saved');
    const input = (): void => { w.inside.xrayPage.boxes[0].el.dispatchEvent(new Event('input', { bubbles: true })); };
    type(w, 'Typed'); input();
    const s = w.p.section(w.ids.xray);
    await w.p.saveSection(Object.assign(s, { data: Object.assign(s.data, { notes: 'Another' }) }));
    type(w, TYPED); input();
    await w.mode.saved(w.p); await settle();
    expect([isInFile(w, 'Theirs'), isInFile(w, TYPED)]).toEqual([true, false]);
  });
  it('the project’s title being typed as another program’s comes in with the save of another setting does not go over it', async () => {
    const w = await world(), [, page, type] = box('the project title'), { p } = w;
    await w.go(page(w));
    type(w, 'As first saved');
    await w.mode.saved(p); await settle();
    await w.go({ kind: 'references' }); await w.go(page(w));
    changed(w, 'As first saved');
    type(w, TYPED);
    p.settings.paste_dpi = 300;
    await (w.mode as unknown as { change(p: SiProject, l: string, f: () => Promise<void>): Promise<void> }).change(p, 'Edit', () => p.saveSettings()); await settle();
    document.activeElement?.dispatchEvent(new Event('change', { bubbles: true }));
    await w.mode.saved(p); await settle();
    expect([isInFile(w, 'Theirs'), isInFile(w, TYPED), flashes.some((m) => m.includes('Another program changed the same thing'))]).toEqual([true, false, true]);
    // (typed again with theirs on the page, it goes in)
    type(w, 'Typed again');
    await w.mode.saved(p); await settle();
    expect([isInFile(w, 'Theirs'), isInFile(w, 'Typed again')]).toEqual([false, true]);
  });
  it('two saves at once each know when they were asked for', async () => {
    const w = await world(), { p } = w, s = p.section(w.ids.text), guard = refusalsOf(p);
    const put = (id: string, label: string) => (): Promise<void> => p.setFigureEntry(s, id, (now) => ({ ...now, label }));
    await put('f-1', 'One')(); await put('f-2', 'As first saved')();
    changed(w, 'As first saved');
    const read = p.folder.readText.bind(p.folder);
    vi.spyOn(p.folder, 'readText').mockImplementation(async (...a) => { await tick(); return read(...a); });
    const saves = [guard.guard([], put('f-1', 'Mine')), guard.guard([], put('f-2', TYPED))].map((f) => f());
    expect((await Promise.allSettled(saves)).map((x) => x.status)).toEqual(['fulfilled', 'rejected']);
    expect([isInFile(w, 'Theirs'), isInFile(w, 'Mine'), isInFile(w, TYPED)]).toEqual([true, true, false]);
    // (asked for once more, by someone who has been told)
    await guard.guard([], put('f-2', TYPED))();
    expect([isInFile(w, 'Theirs'), isInFile(w, TYPED)]).toEqual([false, true]);
  });
});
