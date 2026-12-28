// @vitest-environment jsdom
// Saves of an SI project while another program changes the same files (coordinators #2614).
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import * as E from '../src/si/scheme-edit';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { compoundAnchor, FLAGS_FILE } from '../src/si/flag-threads';
import { JournalFolder } from '../src/si/journal';
import { ChangedOutsideError, SiProject } from '../src/si/project';
import { SiMode } from '../src/ui/si-mode';
import { SiRichBox } from '../src/ui/si-rich';

type Json = Record<string, unknown>;

const proto = HTMLDialogElement.prototype as { showModal?: () => void; close?: () => void };
proto.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
proto.close ??= function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
beforeEach(() => { document.body.innerHTML = ''; });
const settled = (): Promise<unknown> => new Promise((ok) => { setTimeout(ok, 0); });
const press = async (label: string): Promise<void> => { await settled(); [...document.querySelectorAll('dialog button')].find((b) => b.textContent?.trim() === label)!.dispatchEvent(new MouseEvent('click', { bubbles: true })); await settled(); };

async function project() {
  const disk = new MemoryFolder('Example'), made = await SiProject.create(disk, 'Example'), s = await made.addSection('data', 'Data');
  for (const name of ['Benzoic acid', 'Phenol', 'Aniline']) await made.addCompound(s.id, undefined, name);
  const p = await SiProject.open(new JournalFolder(disk));
  const read = async (path: string): Promise<Json> => JSON.parse((await disk.readText(path))!) as Json;
  /** Another program saves a file. */
  const outside = async (path: string, f: (x: Json) => void): Promise<void> => { const x = await read(path); f(x); await disk.writeText(path, JSON.stringify(x)); };
  return { disk, p, outside, read, data: p.dataSections[0], c: p.compounds[0] };
}
/** The SI page's question whose version stays. */
const asks = (p: SiProject, e: unknown, isText: boolean): void => {
  const m = Object.create(SiMode.prototype) as SiMode;
  Object.defineProperty(m, 'project', { value: p });
  (m as unknown as { whose(p: SiProject, e: unknown, mine: () => void, theirs: () => void, isText: boolean): void }).whose(p, e, () => {}, () => {}, isText);
};

describe('an SI project that another program changes meanwhile', () => {
  it.each(['Use the Other Version', 'Cancel'])('saves the old value typed again after %s', async (choice) => {
    const { p, c, outside, read } = await project(), file = `${c.folder}/compound.json`;
    await p.setValue(c, 'yield', { percent: '70' });
    await outside(file, (x) => { (x.values as Json).yield = { percent: '50' }; });
    asks(p, await p.setValue(c, 'yield', { percent: '82' }).catch((e: unknown) => e), false);
    await press(choice);
    await p.setValue(c, 'yield', { percent: '70' });
    expect([(await read(file)).values, c.data.values]).toMatchObject([{ yield: { percent: '70' } }, { yield: { percent: '70' } }]);
  });

  it('asks before a text that another program put back is replaced', async () => {
    const { p, disk } = await project(), s = await p.addSection('text', 'Notes'), file = `${s.folder}/content.txt`;
    await p.writeSectionText(s, 'First.');
    let saving: Promise<unknown> = Promise.resolve();
    const box = new SiRichBox('First.', { label: (r: string) => r, changed: (v: string, knew: readonly string[]) => { saving = p.writeSectionText(s, v, knew).then(() => null, (e: unknown) => e); } } as never, true);
    const type = async (t: string): Promise<unknown> => { box.el.textContent = t; box.commit(); return saving; };
    expect(await type('Second.')).toBeNull();
    await disk.writeText(file, 'First.');
    expect(await type('Third.')).toBeInstanceOf(ChangedOutsideError);
    expect(await disk.readText(file)).toBe('First.');
  });

  it('joins a reference list that was made after it was opened', async () => {
    const { disk } = await project();
    disk.files.delete('references.json');
    const p = await SiProject.open(new JournalFolder(disk));
    await disk.writeText('references.json', JSON.stringify([{ id: 'r-other', doi: '10.1000/b' }]));
    const id = await p.addReference({ doi: '10.1000/c' });
    expect((JSON.parse((await disk.readText('references.json'))!) as Json[]).map((r) => r.id).sort()).toEqual(['r-other', id].sort());
    expect(p.references).toHaveLength(2);
  });

  it('keeps the order another program gave a section at every later save', async () => {
    const { p, data, outside, read } = await project(), file = `${data.folder}/section.json`, [a, b, d] = data.items.map((x) => x.id);
    await outside(file, (x) => { x.compound_order = [d, a]; });
    for (const name of ['Results', 'More results']) {
      await p.renameSection(data.id, name);
      expect(await read(file)).toMatchObject({ name, compound_order: [d, a] });
    }
    // (the page that is off the list is still shown here)
    expect(data.items.map((x) => x.id)).toEqual([d, a, b]);
    // (put somewhere by the person, it is in the list again)
    await p.moveCompound(b, data.id, 0);
    expect((await read(file)).compound_order).toEqual([b, d, a]);
  });

  it('saves nothing over project settings in a newer file format', async () => {
    const { p, outside, read } = await project(), was = p.settings.title, said: string[] = [];
    p.onReadOnly = (m) => { said.push(m); };
    await outside('project.json', (x) => { x.format_version = 9; x.new_thing = 1; });
    await expect(p.changeSettings(['title'], () => { p.settings.title = 'Mine'; })).rejects.toThrow(/newer file format/);
    expect(await read('project.json')).toMatchObject({ format_version: 9, new_thing: 1 });
    expect([p.readOnly, p.settings.title]).toEqual([true, was]);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('file format 9');
  });

  it('leaves no section half deleted or half added when the project is in a newer file format', async () => {
    const { p, data, disk, outside } = await project(), files = (d = disk): string[] => [...d.files.keys()].filter((x) => x.startsWith('sections/')).sort(), had = files();
    await outside('project.json', (x) => { x.format_version = 9; });
    await expect(p.deleteSection(data.id)).rejects.toThrow(/newer file format/);
    expect([files(), p.dataSections, p.readOnly]).toEqual([had, [data], true]);
    const q = await project(), hadQ = files(q.disk);
    await q.outside('project.json', (x) => { x.format_version = 9; });
    await expect(q.p.addSection('text', 'Notes')).rejects.toThrow(/newer file format/);
    expect([files(q.disk), q.p.readOnly]).toEqual([hadQ, true]);
    // (nor half restored from the Trash)
    const t = await project();
    await t.p.deleteSection(t.data.id);
    const gone = [...t.disk.files.keys()].sort();
    await t.outside('project.json', (x) => { x.format_version = 9; });
    await expect(restoreFromTrash(t.p, (await listTrash(t.p))[0].id)).rejects.toThrow(/newer file format/);
    expect([...t.disk.files.keys()].sort()).toEqual(gone);
    // (and one restored keeps the settings another program changed meanwhile)
    const s = await project();
    await s.p.deleteSection(s.data.id);
    await s.outside('project.json', (x) => { x.authors = 'Example Lab'; });
    await restoreFromTrash(s.p, (await listTrash(s.p))[0].id);
    expect(await s.read('project.json')).toMatchObject({ authors: 'Example Lab' });
  });

  it('lists a compound of a scheme again once a box shows it', async () => {
    const { p, data, outside, read } = await project(), k = await p.addScheme(data.id), file = `${k.folder}/scheme.json`;
    const box = E.editorData(k).steps[0].products[0], made = (await E.markAsCompound(p, k, String(box.id)))!;
    await E.unlinkBox(p, k, String(box.id));
    await outside(file, (x) => { x.children = []; });
    await p.saveScheme(k);
    expect((await read(file)).children).toEqual([]);
    await E.linkCompound(p, k, String(box.id), made.id);
    expect((await read(file)).children).toEqual([made.id]);
  });

  it('says so when the flag reply being changed was changed by another program', async () => {
    const { p, c, outside, read } = await project(), at = compoundAnchor(c.id, 'yield');
    await p.setFlag(c, 'yield', true, 'Check');
    await p.replyToFlag(at, 'One'); await p.replyToFlag(at, 'Two');
    const replies = (x: Json): Json[] => ((x.threads as Json)[at] as { replies: Json[] }).replies;
    await outside(FLAGS_FILE, (x) => { replies(x)[0].text = 'Theirs'; });
    await expect(p.editFlagNote(at, 0, 'Mine')).rejects.toThrow(/was not saved/);
    // (it is shown as it is there, and the change made again is saved)
    expect(p.flagFile.threads[at].replies[0].text).toBe('Theirs');
    await p.editFlagNote(at, 0, 'Mine');
    await outside(FLAGS_FILE, (x) => { replies(x)[0].text = 'Again'; });
    await expect(p.removeFlagReply(at, 0)).rejects.toThrow(/was not saved/);
    expect(replies(await read(FLAGS_FILE)).map((r) => r.text)).toEqual(['Again', 'Two']);
    // (one deleted there is simply gone)
    await outside(FLAGS_FILE, (x) => { replies(x).shift(); });
    await p.removeFlagReply(at, 0);
    expect(replies(await read(FLAGS_FILE)).map((r) => r.text)).toEqual(['Two']);
    // (nor is anything said of one that is not shown any more: a button pressed twice)
    await p.removeFlagReply(at, 1);
  });
});
