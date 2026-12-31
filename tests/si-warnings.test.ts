// @vitest-environment jsdom
//
// An SI project's warnings in the shared system: the project's own can be ignored too, types can be off for the
// project, both are kept in project.json and put together warning by warning when two people changed them,
// and a compound's ignored warnings stay as they always were kept.
import { describe, expect, it } from 'vitest';
import { JournalFolder } from '../src/si/journal';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { projectWarnings } from '../src/si/project-warnings';
import { itemsOf } from '../src/si/merge/items';
import { IGNORED, projectIgnores, siShown, siTypesOff, siWarningType, storeSiTypesOff, TYPES_OFF } from '../src/si/warning-types';
import { siWarnings, type AnyWarning } from '../src/ui/si-warnings';
import { offTypes } from '../src/ui/warnings-view';
import type { SiWarning } from '../src/si/checks';

async function project() {
  const folder = new JournalFolder(new MemoryFolder('P'));
  const p = await SiProject.create(folder, 'P');
  const s = await p.addSection('data', 'Products');
  const c = await p.addCompound(s.id, undefined, 'Benzocaine');
  await p.addSection('xray', 'Crystal');
  await p.addSection('xray', 'Second crystal');
  return { p, folder, c };
}
const compoundWarning = (over: Partial<SiWarning> = {}): SiWarning => ({ check: 'yield', field: 'yield', message: 'Yield: 10 mg is 50%, not 80%.', key: 'yield', fingerprint: 'abc', legacy: '', ...over });

describe('the project\'s own warnings', () => {
  it('have a key of their own each, and the same one the next time', async () => {
    const { p } = await project();
    const list = await projectWarnings(p), again = await projectWarnings(p);
    expect(list.map((w) => w.check)).toEqual(['xray', 'xray']);
    expect(new Set(list.map((w) => w.key)).size).toBe(2);
    expect(again).toEqual(list);
    for (const w of list) expect(siWarningType(w)).toBe('si.xray');
  });

  it('are ignored with a reason, saved, reopened, undone, and come back when what they are about changes', async () => {
    const { p, folder } = await project();
    const [w, other] = await projectWarnings(p);
    await folder.step('Ignore Warning', () => p.dismissWarning(null, w, ' not used '));
    expect(p.settings[IGNORED]).toMatchObject({ [w.key]: { fingerprint: w.fingerprint, message: w.message, reason: 'not used' } });
    const back = await SiProject.open(folder);
    expect(projectIgnores(back.settings, w)).toBe(true);
    expect(projectIgnores(back.settings, other)).toBe(false);
    expect(projectIgnores(back.settings, { ...w, fingerprint: 'other' })).toBe(false);
    await folder.undo();
    expect(projectIgnores((await SiProject.open(folder)).settings, w)).toBe(false);
  });

  it('leave nothing in project.json once restored', async () => {
    const { p, folder } = await project();
    const before = await folder.readText('project.json');
    const [w] = await projectWarnings(p);
    await p.dismissWarning(null, w);
    await p.setWarningsOff(['si.yield']);
    expect(await folder.readText('project.json')).not.toBe(before);
    await p.restoreWarnings([{ c: null, key: w.key }], null);
    expect(await folder.readText('project.json')).toBe(before);
  });

  it('of the same thing said twice on one page are two', async () => {
    const { p } = await project();
    const t = await p.addSection('text', 'Notes');
    await p.writeSectionText(t, '!Table{t1} one\n\n!Table{t1} two\n');
    const list = (await projectWarnings(p)).filter((w) => w.place[1] === t.id);
    expect(list.length).toBeGreaterThan(0);
    expect(new Set(list.map((w) => w.key)).size).toBe(list.length);
  });
});

describe('types off for a project', () => {
  it('are an object in project.json, merged one by one, and keep a newer version\'s', () => {
    const settings: Record<string, unknown> = { [TYPES_OFF]: { 'si.later-type': true, 'si.odd': 'maybe' } };
    expect(siTypesOff(settings)).toEqual(['si.later-type']);
    storeSiTypesOff(settings, ['si.later-type', 'si.yield']);
    expect(settings[TYPES_OFF]).toEqual({ 'si.odd': 'maybe', 'si.later-type': true, 'si.yield': true });
    storeSiTypesOff(settings, undefined);
    expect(settings[TYPES_OFF]).toEqual({ 'si.odd': 'maybe' });
    const items = itemsOf(new Map([['project.json', new TextEncoder().encode(JSON.stringify({ warnings_off: { 'si.yield': true, 'si.xray': true }, dismissed_warnings: { 'xray:s-1': { fingerprint: 'a' } } }))]]) as never).items;
    const keys = [...items.keys()].filter((k) => /warnings/.test(k)).join('\n');
    expect(keys).toMatch(/warnings_off\/si\.yield/);
    expect(keys).toMatch(/warnings_off\/si\.xray/);
    expect(keys).toMatch(/dismissed_warnings\/xray/);
    for (const x of [null, 3, ['si.yield'], 'si.yield']) expect(siTypesOff({ [TYPES_OFF]: x })).toBeUndefined();
  });

  it('hide a type here and leave the rest; one this version has no type for always shows', () => {
    expect(siShown(compoundWarning(), 'list', ['si.yield'])).toBe(false);
    expect(siShown(compoundWarning(), 'list', ['si.xray'])).toBe(true);
    expect(siShown({ check: 'new', key: 'new:1' }, 'list', ['si.yield'])).toBe(true);
    // (another reading of the same data in many real SIs: a review alone stops on it)
    expect(siShown({ check: 'frequency', key: 'frequency:r-1' }, 'list', undefined)).toBe(false);
    expect(siShown({ check: 'frequency', key: 'frequency:r-1' }, 'review', undefined)).toBe(true);
  });
});

describe('the shared choices on an SI project', () => {
  async function rig() {
    const got = await project(), { p, c, folder } = got;
    const w = compoundWarning(), own = await projectWarnings(p);
    let last: Promise<void> = Promise.resolve();
    const labels: string[] = [];
    const host = siWarnings({
      project: () => p,
      all: () => [...own.map((x): AnyWarning => ({ c: null, w: x })), { c, w }, { c, w: compoundWarning({ check: 'hrms', key: 'hrms:ppm', message: 'HRMS error +9.9 ppm.' }) }],
      where: (x) => x.c?.id ?? x.w.place[1], text: (x) => x.w.message, goTo: () => {},
      change: (label, f) => { labels.push(label); last = last.then(() => folder.step(label, () => f(p))).then(() => {}); },
      reason: async () => 'two steps',
    }, { setOffEverywhere: () => {}, settings: () => {}, review: () => {} });
    return { ...got, host, labels, done: async () => { await new Promise((r) => setTimeout(r)); await last; } };
  }

  it('ignore, turn off and restore all, each in one step for Undo', async () => {
    const { p, c, host, labels, done, folder } = await rig();
    expect(host.items('list').map((x) => x.type)).toEqual(['si.xray', 'si.xray', 'si.yield', 'si.hrms-mass']);
    host.ignore(host.items('list').filter((x) => x.type !== 'si.hrms-mass'));
    await done();
    expect(host.items('list').map((x) => x.type)).toEqual(['si.hrms-mass']);
    expect(host.ignored()).toHaveLength(3);
    expect((c.data.dismissed as Record<string, unknown>).yield).toMatchObject({ fingerprint: 'abc' });
    host.setOffHere('si.hrms-mass', true);
    await done();
    expect(host.items('list')).toEqual([]);
    expect(host.items('review')).toEqual([]);
    expect(host.fileOff()).toEqual(['si.hrms-mass']);
    host.restoreAll();
    await done();
    expect(host.items('list')).toHaveLength(4);
    expect(host.fileOff()).toBeUndefined();
    expect(labels).toEqual(['Ignore Warnings', 'Turn Off Warning', 'Restore All Warnings']);
    // (one Undo takes back the whole of it)
    await folder.undo();
    const back = await SiProject.open(folder);
    expect(siTypesOff(back.settings)).toEqual(['si.hrms-mass']);
    expect(Object.keys(back.settings[IGNORED] as object)).toHaveLength(2);
    expect(p.compounds).toHaveLength(1);
  });

  it('show a type turned off while a structure of the project was drawn, and turn it on again', async () => {
    const { host, done } = await rig();
    host.setOffHere('structure.too-many-bonds', true);
    await done();
    expect(offTypes(host).here).toEqual(['structure.too-many-bonds']);
    host.restoreAll();
    await done();
    expect(host.fileOff()).toBeUndefined();
  });

  it('keeps the reason given', async () => {
    const { c, host, done } = await rig();
    host.ignoreBecause!(host.items('list').find((x) => x.type === 'si.yield')!);
    await done();
    expect((c.data.dismissed as Record<string, unknown>).yield).toMatchObject({ reason: 'two steps' });
  });
});
