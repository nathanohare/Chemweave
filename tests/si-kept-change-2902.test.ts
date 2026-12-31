// @vitest-environment jsdom
//
// A change to an SI project that could not be written as its tab, or its page, was left (coordinators #2902): it stays with
// the project, which is unsaved until it is written, rather than being forgotten. Text only: no chemistry values.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import type { SiProject } from '../src/si/project';
import type { SiMode } from '../src/ui/si-mode';
import { SiRichBox } from '../src/ui/si-rich';
import { decode, flashes, makeMode, modalWindows, openProject, show, tabOf, tick } from './review-batch06-helpers';
import './doc-mode-harness';

beforeAll(modalWindows);
const alerts: string[] = [];
beforeEach(() => { document.body.innerHTML = ''; flashes.length = 0; alerts.length = 0; });
const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await tick(); };
type Inside = { boxes: SiRichBox[]; pick: { kind: string; id?: string }; shownKey: string; refresh(): void };

async function world() {
  const told: SiProject[] = [], one = await openProject('Example'), two = await openProject('Other');
  const mode = makeMode({ notAll: (p: SiProject) => { told.push(p); }, tell: (m: string) => { alerts.push(m); } }) as SiMode, tabs = [tabOf(one.p, 1), tabOf(two.p, 2)], c = one.p.compounds[0];
  let isFull: boolean | string = false;
  for (const f of ['writeText', 'writeBytes'] as const) {
    const real = (one.p.folder as unknown as Record<string, (...a: unknown[]) => Promise<void>>)[f].bind(one.p.folder);
    vi.spyOn(one.p.folder as never, f as never).mockImplementation((async (...a: unknown[]) => { if (isFull === true || (isFull && String(a[0]).startsWith(isFull))) throw new Error('The disk is full.'); await real(...a); }) as never);
  }
  const inside = mode as unknown as Inside;
  const go = (pick: Inside['pick']): void => { inside.pick = pick; inside.shownKey = ''; inside.refresh(); };
  show(mode, tabs[0]);
  go({ kind: 'compound', id: c.id });
  await settle();
  /** What the compound's first text box holds, typed. */
  const type = (text: string): SiRichBox => { const box = inside.boxes[0]; box.set(text); box.unsaved(); return box; };
  const holds = (text: string): boolean => [...one.f.files.keys()].some((k) => k.startsWith(`${c.folder}/`) && decode(one.f, k).includes(text));
  // (whether all of the project is written, as main.ts asks before each save)
  const main = readFileSync('src/main.ts', 'utf8'), at = main.indexOf('async function siTyped(');
  const siTyped = new Function('siMode', 'siFileStates', 'siWebStates', `${ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}; return siTyped;`)(mode, new Map(), new Map()) as (p: SiProject, wait: (x: Promise<void>) => Promise<void>) => Promise<boolean>;
  return { mode, tabs, one, two, told, go, type, holds, all: () => siTyped(one.p, (x) => x), /** Nothing can be written, or nothing below a folder. */
    full: (is: boolean | string) => { isFull = is; } };
}

describe('an SI change that could not be written as its tab was left', () => {
  const choose = async (label: string): Promise<void> => { [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')].find((b) => b.textContent === label)!.click(); await settle(); };
  const asked = (): boolean => !!document.querySelector('dialog[open]');
  it('leaves the project unsaved, and is written by the next save that can', async () => {
    const w = await world();
    w.full(true);
    w.type('Stirred under nitrogen.');
    show(w.mode, w.tabs[1]);
    await settle();
    expect(w.told).toContain(w.one.p);
    // (each save made meanwhile lacks it, and says so)
    for (let n = 0; n < 2; n++) expect(await w.all()).toBe(false);
    w.full(false);
    expect([await w.all(), w.holds('Stirred under nitrogen.')]).toEqual([true, true]);
    expect(await w.all()).toBe(true);
    expect(w.two.p.compounds.some((c) => [...w.two.f.files.keys()].some((k) => k.startsWith(c.folder) && decode(w.two.f, k).includes('under nitrogen')))).toBe(false);
  });
  it('is written, and shown, as its tab shows again', async () => {
    const w = await world();
    w.full(true);
    w.type('Stirred under nitrogen.');
    show(w.mode, w.tabs[1]);
    await settle();
    w.full(false);
    show(w.mode, w.tabs[0]);
    await settle();
    expect([w.holds('Stirred under nitrogen.'), document.body.textContent!.includes('Stirred under nitrogen.'), await w.all()]).toEqual([true, true, true]);
  });
  it('gives way to what is typed after it', async () => {
    const w = await world();
    w.full(true);
    w.type('Stirred under nitrogen.');
    show(w.mode, w.tabs[1]);
    await settle();
    show(w.mode, w.tabs[0]);
    await settle();
    w.type('Stirred under argon.');
    w.full(false);
    expect([await w.all(), w.holds('Stirred under argon.'), w.holds('Stirred under nitrogen.')]).toEqual([true, true, false]);
  });
  it('is kept too when only its page was left', async () => {
    const w = await world();
    w.full(true);
    w.type('Stirred under nitrogen.');
    w.go({ kind: 'project' });
    await settle();
    expect([await w.all(), w.told.length > 0]).toEqual([false, true]);
    w.full(false);
    expect([await w.all(), w.holds('Stirred under nitrogen.')]).toEqual([true, true]);
  });
  for (const isKept of [false, true]) it(`is given back, not put over another program’s change to the same text${isKept ? ' made while it was kept' : ''}`, async () => {
    const w = await world();
    w.type('As it was.');
    await w.mode.saved(w.one.p);
    const key = [...w.one.f.files.keys()].find((k) => decode(w.one.f, k).includes('As it was.'))!, theirs = decode(w.one.f, key).replace('As it was.', 'Theirs.');
    w.full(isKept);
    w.type('Stirred under nitrogen.');
    if (!isKept) w.one.f.files.set(key, new TextEncoder().encode(theirs));
    show(w.mode, w.tabs[1]);
    await settle();
    expect([alerts.length, w.told.length > 0]).toEqual([isKept ? 0 : 1, true]);
    w.full(false);
    w.one.f.files.set(key, new TextEncoder().encode(theirs));
    show(w.mode, w.tabs[0]);
    await settle();
    expect([alerts.length, alerts[0]?.includes('“Stirred under nitrogen.” was not saved, because another program'), asked(), decode(w.one.f, key)]).toEqual([1, true, false, theirs]);
    expect([await w.all(), w.mode.unwritten(w.one.p), document.body.textContent!.includes('Theirs.')]).toEqual([true, false, true]);
  });
  it('made on a page with saves of its own is said once the tab shows, and the project is unsaved until then', async () => {
    const w = await world();
    w.go({ kind: 'project' });
    await settle();
    const front = (w.mode as unknown as { front: { commit(): Promise<void> } }).front, real = front.commit.bind(front);
    front.commit = async () => { await real(); w.one.p.refusals++; };
    show(w.mode, w.tabs[1]);
    await settle();
    expect([w.told.length > 0, await w.all()]).toEqual([true, false]);
    show(w.mode, w.tabs[0]);
    expect(flashes.join()).toContain('could not be written when its tab was left');
  });
  for (const how of ['its page', 'its tab'] as const) it(`never goes over what was typed again after ${how} was left`, async () => {
    const w = await world(), { id } = w.one.p.compounds[0];
    w.full(true);
    w.type('Stirred under nitrogen.');
    if (how === 'its page') w.go({ kind: 'project' }); else show(w.mode, w.tabs[1]);
    await settle();
    w.full(false);
    if (how === 'its page') w.go({ kind: 'compound', id }); else show(w.mode, w.tabs[0]);
    await settle();
    w.type('Stirred under argon.').commit();
    await settle();
    expect(w.holds('Stirred under argon.')).toBe(true);
    for (let n = 0; n < 2; n++) expect([await w.all(), w.holds('Stirred under argon.'), w.holds('Stirred under nitrogen.')]).toEqual([true, true, false]);
    await settle();
    expect([document.body.textContent!.includes('Stirred under argon.'), document.body.textContent!.includes('Stirred under nitrogen.')]).toEqual([true, false]);
  });
  it('the page shows the later of the two once both are written', async () => {
    const w = await world();
    w.full(true);
    w.type('Stirred under nitrogen.');
    show(w.mode, w.tabs[1]);
    await settle();
    show(w.mode, w.tabs[0]);
    await settle();
    expect(flashes.at(-1)).toContain('“Stirred under nitrogen.” could not be saved yet');
    w.type('Stirred under argon.');
    w.full(false);
    await w.all();
    await settle();
    expect([document.body.textContent!.includes('Stirred under argon.'), document.body.textContent!.includes('Stirred under nitrogen.')]).toEqual([true, false]);
  });
  it('that still can’t be written when a later change is, is given back rather than tried for ever', async () => {
    const w = await world(), [c, other] = w.one.p.compounds;
    w.full(`${c.folder}/`);
    w.type('Stirred under nitrogen.');
    w.go({ kind: 'compound', id: other.id });
    await settle();
    for (let n = 0; n < 3; n++) expect(await w.all()).toBe(false);
    expect(alerts).toEqual([]);
    w.type('Filtered.').commit();
    await settle();
    expect([alerts.length, alerts[0]?.includes('“Stirred under nitrogen.” could not be saved'), await w.all()]).toEqual([1, true, true]);
  });
  it('is given back when the project is read again', async () => {
    const w = await world();
    w.full(true);
    w.type('Stirred under nitrogen.');
    show(w.mode, w.tabs[1]);
    await settle();
    w.full(false);
    await w.one.p.reload();
    await w.all();
    expect([alerts.length, alerts[0]?.includes('“Stirred under nitrogen.”'), await w.all()]).toEqual([1, true, true]);
  });
  it('goes with Don’t Save', async () => {
    const w = await world();
    w.full(true);
    w.type('Stirred under nitrogen.');
    show(w.mode, w.tabs[1]);
    await settle();
    w.full(false);
    w.mode.dropHeld(w.one.p);
    await w.mode.saved(w.one.p);
    expect(w.holds('Stirred under nitrogen.')).toBe(false);
  });
  it('made on a page with saves of its own, whose tab shows again before it fails, is said then', async () => {
    const w = await world();
    w.go({ kind: 'project' });
    await settle();
    const front = (w.mode as unknown as { front: { commit(): Promise<void> } }).front;
    const fails: (() => void)[] = [];
    front.commit = () => new Promise<void>((r) => { fails.push(r); });
    show(w.mode, w.tabs[1]);
    show(w.mode, w.tabs[0]);
    w.one.p.refusals++;
    for (const f of fails) f();
    await settle();
    expect([flashes.join().includes('could not be written when its tab was left'), w.mode.unwritten(w.one.p)]).toEqual([true, false]);
  });
  /** The compound's notes, which are a file of their own; typed as a person does (set() alone forgets what the box knows its file by). */
  const notes = (w: Awaited<ReturnType<typeof world>>, text: string): SiRichBox => {
    const box = (w.mode as unknown as Inside).boxes.find((b) => b.el.closest('[data-key]')?.getAttribute('data-key') === 'notes')!, knew = [...box.knew];
    box.set(text); box.knew = knew; box.unsaved();
    return box;
  };
  it('is not taken for another program’s when its text file is typed in again', async () => {
    const w = await world(), { id } = w.one.p.compounds[0];
    w.full(true); notes(w, 'Older note.');
    w.go({ kind: 'project' }); await settle();
    w.full(false);
    w.go({ kind: 'compound', id }); await settle();
    notes(w, 'Newer note.').commit(); await settle();
    expect([asked(), w.holds('Newer note.'), w.holds('Older note.'), await w.all()]).toEqual([false, true, false, true]);
  });
  it('is written in turn when the same text was kept twice', async () => {
    const w = await world(), { id } = w.one.p.compounds[0];
    w.full(true); notes(w, 'Older note.');
    w.go({ kind: 'project' }); await settle();
    w.go({ kind: 'compound', id }); await settle();
    notes(w, 'Newer note.');
    w.go({ kind: 'project' }); await settle();
    w.full(false);
    expect([await w.all(), asked(), w.holds('Newer note.'), w.holds('Older note.')]).toEqual([true, false, true, false]);
  });
  /** The file of the notes, once they were saved. */
  const noted = async (w: Awaited<ReturnType<typeof world>>): Promise<string> => {
    notes(w, 'As it was.'); await w.mode.saved(w.one.p);
    return [...w.one.f.files.keys()].find((k) => decode(w.one.f, k).includes('As it was.'))!;
  };
  const theirs = (w: Awaited<ReturnType<typeof world>>, key: string): void => { w.one.f.files.set(key, new TextEncoder().encode('Theirs.')); };
  for (const pick of ['Cancel', 'Keep Mine', 'Use the Other Version']) it(`asked about as only its page was left: ${pick}`, async () => {
    const w = await world(), key = await noted(w);
    notes(w, 'Mine note.'); theirs(w, key);
    w.go({ kind: 'project' }); await settle();
    await choose(pick);
    // (Cancel can't leave it in its box, which is gone)
    expect([alerts.length, alerts[0]?.includes('“Mine note.”') ?? false, decode(w.one.f, key), await w.all(), asked()]).toEqual([pick === 'Cancel' ? 1 : 0, pick === 'Cancel', pick === 'Keep Mine' ? 'Mine note.' : 'Theirs.', true, false]);
  });
  it('never goes over something newer, whatever is kept, refused or typed since', async () => {
    const w = await world(), key = await noted(w), { id } = w.one.p.compounds[0];
    // (kept, then refused as another program's; then a newer one on top of theirs, kept too)
    w.full(true); notes(w, 'Older mine.');
    show(w.mode, w.tabs[1]); await settle();
    theirs(w, key);
    show(w.mode, w.tabs[0]); w.go({ kind: 'compound', id }); await settle();
    notes(w, 'Theirs. Newer addition.');
    w.go({ kind: 'project' }); await settle();
    w.full(false);
    await w.all(); await settle();
    for (let n = 0; n < 3 && asked(); n++) await choose('Keep Mine');
    await w.all();
    expect([decode(w.one.f, key), asked(), w.mode.unwritten(w.one.p)]).toEqual(['Theirs. Newer addition.', false, false]);
    expect(alerts.join()).toContain('“Older mine.”');
  });
  /** A plain field of the compound, typed in. */
  const field = (w: Awaited<ReturnType<typeof world>>, text: string): void => {
    const input = document.querySelector<HTMLInputElement>('[data-key="name"] input')!;
    input.focus(); input.value = text; input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const nameFile = (w: Awaited<ReturnType<typeof world>>): { key: string; put: (name: string) => void; name: () => string } => {
    const key = `${w.one.p.compounds[0].folder}/compound.json`;
    return { key, put: (name) => { w.one.f.files.set(key, new TextEncoder().encode(JSON.stringify((({ values, ...rest }) => ({ ...rest, values: { ...values, name: { text: name } } }))(JSON.parse(decode(w.one.f, key)))))); }, name: () => JSON.parse(decode(w.one.f, key)).values.name.text };
  };
  it('kept twice, never goes over another program’s change to the same field', async () => {
    const w = await world(), { id } = w.one.p.compounds[0], f = nameFile(w);
    w.full(true);
    for (const t of ['Kept first', 'Kept second']) { field(w, t); w.go({ kind: 'project' }); await settle(); w.go({ kind: 'compound', id }); await settle(); }
    f.put('Theirs');
    w.full(false);
    await w.all(); await settle(); await w.all();
    expect([f.name(), asked(), alerts.join().includes('Kept first'), alerts.join().includes('Kept second')]).toEqual(['Theirs', false, true, true]);
  });
  for (const pick of ['Cancel', 'Keep Mine', 'Keep Mine, with another tab showing']) it(`a field whose page was left is asked about, and given back when it isn’t written: ${pick}`, async () => {
    const w = await world(), f = nameFile(w);
    field(w, 'Mine'); f.put('Theirs');
    w.go({ kind: 'project' }); await settle();
    expect(asked()).toBe(true);
    if (pick.includes('tab')) { show(w.mode, w.tabs[1]); await settle(); }
    await choose(pick.split(',')[0]);
    const isMine = pick === 'Keep Mine';
    expect([f.name(), alerts.join().includes('“Mine”')]).toEqual([isMine ? 'Mine' : 'Theirs', !isMine]);
  });
});
