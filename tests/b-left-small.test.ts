// @vitest-environment jsdom
//
// The paragraph settings shown for paragraphs that differ (Side Panel, Line Spacing); AutoSave in a browser once the file
// is gone; a hidden file in an SI Project's trash folder.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { docMode } from './doc-mode-harness';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { Keeper } from '../src/keep/keeper';
import { memoryStore } from '../src/keep/store';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { deleteFromTrash, listTrash } from '../src/si/trash';
import { PanelFields, buildParaRows } from '../src/ui/para-rows';
import type { ParaStyle } from '../src/document/document';
import type { Tab, Workspace } from '../src/workspace';

afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the paragraph settings of paragraphs that differ', () => {
  it('are empty in the Side Panel, and those they share are shown', () => {
    const all: ParaStyle[] = [{ indent: 18, spaceAfter: 6, keepNext: true, line: 2 }, { indent: 36, spaceAfter: 6, align: 'center', linePt: 14, lineRule: 'exact' }];
    let given: ParaStyle[] = all;
    const said: Partial<ParaStyle>[] = [], sec = document.body.appendChild(document.createElement('div')), kit = new PanelFields(() => {});
    const show = buildParaRows(sec, kit, { para: () => given[0], all: () => given, apply: (patch) => said.push(patch) }, { colBreak: true, linesId: 'lines' });
    const now = (key: string) => { const el = kit.fields.get(key)!; return el instanceof HTMLInputElement && el.type === 'checkbox' ? (el.indeterminate ? null : el.checked) : el.value; };
    const keys = ['p-align', 'p-indent', 'p-after', 'p-rule', 'p-line', 'p-keep', 'p-break'];
    show();
    expect(keys.map(now)).toEqual(['', '', '6', '', '', null, false]);
    // (At is points for one and times for the other)
    expect((kit.fields.get('p-line') as HTMLInputElement).disabled).toBe(true);
    // (left as they are, they change nothing)
    for (const k of ['p-indent']) kit.fields.get(k)!.dispatchEvent(new Event('change', { bubbles: true }));
    expect(said).toEqual([]);
    expect(now('p-indent')).toBe('');
    // (a box neither on nor off goes on)
    (kit.fields.get('p-keep') as HTMLInputElement).click();
    expect(said).toHaveLength(1);
    given = [all[0], all[0]];
    show();
    expect(keys.map(now)).toEqual(['left', '0.25', '6', 'multiple', '2', true, false]);
  });

  it('are empty in Home ▸ Line Spacing and the Side Panel of a document', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'One\nTwo' }], paras: [{ line: 1.5 }, { line: 2 }] });
    const doc = dm as never as { updateRibbon(): void; panel: { fields: Map<string, HTMLInputElement>; update(): void } };
    const shown = () => { doc.updateRibbon(); doc.panel.update(); return [document.querySelector<HTMLSelectElement>('#doc-line')!.value, doc.panel.fields.get('p-line')!.value]; };
    f.ed.select(0, 7);
    expect(shown()).toEqual(['', '']);
    f.ed.select(0, 2);
    expect(shown()).toEqual(['1.5', '1.5']);
  }, 60_000);
});

describe('AutoSave in a browser', () => {
  it('waits when the file is gone, and Save makes it again', async () => {
    const handle = { name: 'a.cdxml', getFile: async () => { throw new DOMException('no', 'NotFoundError'); }, queryPermission: async () => 'granted' };
    const tab = { id: 1, name: 'a.cdxml', mode: 'drawing', ref: { kind: 'handle', handle }, stamp: { modified: 1, size: 2 }, dirty: true } as unknown as Tab;
    const prefs = { ...DEFAULT_KEEP, versionsKeep: 5, versionsDays: 0, autoSave: true, recoveryMinutes: 0, lockFiles: false };
    const keeper = new Keeper({ ws: { tabs: [tab], fileTabs: [tab], canAutoSave: () => true } as unknown as Workspace, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'autosaved')).toBe('stop');
    expect(document.body.textContent).toContain('a.cdxml was moved, renamed or deleted');
    expect(keeper.isMissing(tab)).toBe(true);
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'saved')).toBe('go');
  });
});

describe('Trash of an SI Project', () => {
  it('lists a hidden file put there by hand, which can be deleted, and none of the program’s own', async () => {
    const f = new MemoryFolder('Example'), p = await SiProject.create(f, 'Example SI');
    for (const n of ['.notes', '.DS_Store', '._plain.txt', '.nfs0001', '.sync/x', 'plain.txt']) await f.writeText(`trash/${n}`, 'x');
    expect((await listTrash(p)).map((e) => e.name).sort()).toEqual(['.notes', 'plain.txt']);
    await deleteFromTrash(p, '.notes');
    expect(await f.readText('trash/.notes').catch(() => null)).toBeNull();
    expect((await listTrash(p)).map((e) => e.name)).toEqual(['plain.txt']);
  });
});
