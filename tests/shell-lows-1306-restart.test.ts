// @vitest-environment jsdom
//
// Copies in the restart folder that its list doesn't name: an update that stops after copying some
// unsaved tabs, before its own list is written, leaves them there. The next start deletes only what
// the list it read names, and sets those copies aside, saying where (coordinators #1306).

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { writeCdxml } from '../src/io/cdxml-write';
import { memoryStore, type KeepStore } from '../src/keep/store';
import { forgetRestart, keepForRestart, reopenAfterRestart, settleRestart, MAX_TRIES, type RestartHooks } from '../src/keep/restart';

const measure = (t: string, s: number) => t.length * s * 0.5;
const bytes = (s: string) => new TextEncoder().encode(s);
const hooks: RestartHooks = { liveView: () => null };

function workspace() {
  const host = new Doc();
  const h: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    documents: { read: async () => { throw new Error('no documents here'); }, write: async () => bytes('') },
  };
  return { host, ws: new Workspace(host, h) };
}

function drawing(atoms: number): Uint8Array {
  const d = new Doc();
  d.bulk(() => { for (let i = 0; i < atoms; i++) d.addAtom(i * 14, 0, 6); });
  return bytes(writeCdxml(d, { name: 'x.cdxml', textMeasure: measure }));
}

const names = async (store: KeepStore) => (await store.list('restart')).filter((f) => !f.folder).map((f) => f.name).sort();
/** The copies set aside in `to` (undefined: none were). */
const aside = async (store: KeepStore, to: string | undefined) => (to ? (await store.list(to)).map((f) => f.name).sort() : []);
const list = (tabs: unknown[], more = {}) => bytes(JSON.stringify({ kind: 'restart', made: 1, active: -1, tabs, ...more }));

describe('restart copies the list doesn’t name', () => {
  it('are set aside when the app stopped after copying tabs, with only the note about a damaged list written', async () => {
    const store = memoryStore();
    await store.put('restart/tabs.json', bytes('{'));
    const a = workspace();
    a.host.edit('draw', () => { a.host.addAtom(0, 0); });
    // the app stops as the real list is about to be written: nothing after that write happens
    let lists = 0;
    const stops: KeepStore = { ...store, put: async (k, b) => {
      if (k === 'restart/tabs.json' && ++lists > 1) throw new Error('the app stopped');
      return store.put(k, b);
    } };
    await expect(keepForRestart(a.ws, stops, hooks, 3000)).rejects.toThrow('the app stopped');
    const copy = (await names(store)).find((n) => n !== 'tabs.json')!;
    const data = await store.get(`restart/${copy}`);
    expect(data).not.toBeNull();

    const r = await reopenAfterRestart(workspace().ws, store, hooks);
    expect(r).toMatchObject({ opened: 0, noTabs: true });
    // the list is done with; the copy it never named is where the result says
    expect(await names(store)).toEqual([]);
    expect(await store.get(`${r!.unlisted}/${copy}`)).toEqual(data);

    // no later update deletes it, and it is said only once
    expect(await keepForRestart(workspace().ws, store, hooks, 4000)).toEqual([]);
    expect((await reopenAfterRestart(workspace().ws, store, hooks))?.unlisted).toBeUndefined();
    expect(await store.get(`${r!.unlisted}/${copy}`)).toEqual(data);
  });

  it('are set aside when no list was ever written, and that start is no restart', async () => {
    const store = memoryStore();
    await store.put('restart/tnew-0.cdxml', drawing(3));
    const r = await reopenAfterRestart(workspace().ws, store, hooks);
    expect(r).toMatchObject({ opened: 0, noTabs: true });
    expect(await aside(store, r!.unlisted)).toEqual(['tnew-0.cdxml']);
    expect(await reopenAfterRestart(workspace().ws, store, hooks)).toBeNull();
  });

  it('are only files named as copies are: what the system puts in folders is left alone, and nothing is said', async () => {
    const system = ['.DS_Store', 'Thumbs.db', 'desktop.ini'];
    const store = memoryStore();
    for (const n of system) await store.put(`restart/${n}`, bytes('system'));
    expect(await reopenAfterRestart(workspace().ws, store, hooks)).toBeNull();
    expect(await names(store)).toEqual([...system].sort());
    // (beside a real copy, only the copy goes)
    await store.put('restart/tnew-0.cdxml', drawing(3));
    const r = await reopenAfterRestart(workspace().ws, store, hooks);
    expect(await aside(store, r!.unlisted)).toEqual(['tnew-0.cdxml']);
    expect(await names(store)).toEqual([...system].sort());
    // nor does one that can't be read stop an update that sets a damaged list and its copies aside
    await store.put('restart/tnew-1.cdxml', drawing(3));
    await store.put('restart/tabs.json', bytes('{'));
    const locked: KeepStore = { ...store, getChecked: async (k: string) => { if (k === 'restart/Thumbs.db') throw new Error('busy'); return store.get(k); } } as KeepStore;
    expect(await keepForRestart(workspace().ws, locked, hooks, 3000)).toEqual([]);
    const damaged = (await reopenAfterRestart(workspace().ws, store, hooks))?.damaged;
    expect(await aside(store, damaged)).toEqual(['tabs.json', 'tnew-1.cdxml']);
    expect(await names(store)).toEqual([...system].sort());
  });

  it('stay through an update, whether it installs or fails, until a start sets them aside', async () => {
    for (const fails of [false, true]) {
      const store = memoryStore();
      await store.put('restart/tnew-0.cdxml', drawing(3));
      const a = workspace();
      a.host.edit('draw', () => { a.host.addAtom(0, 0); });
      expect(await keepForRestart(a.ws, store, hooks, 3000)).toEqual([]);
      expect(await names(store)).toHaveLength(3);
      if (fails) { await forgetRestart(store, 3000); expect(await names(store)).toEqual(['tnew-0.cdxml']); }
      const r = await reopenAfterRestart(workspace().ws, store, hooks);
      expect(r?.opened).toBe(fails ? 0 : 1);
      expect(await aside(store, r!.unlisted)).toEqual(['tnew-0.cdxml']);
    }
  });

  it('stay where they are while they, or the list, can’t be read', async () => {
    const store = memoryStore();
    await store.put('restart/tnew-0.cdxml', drawing(3));
    const locked = (key: string): KeepStore => ({ ...store, getChecked: async (k: string) => { if (k === key) throw new Error('busy'); return store.get(k); } } as KeepStore);
    for (const key of ['restart/tnew-0.cdxml', 'restart/tabs.json']) {
      expect(await reopenAfterRestart(workspace().ws, locked(key), hooks)).toBeNull();
      expect(await names(store)).toEqual(['tnew-0.cdxml']);
    }
    // (a damaged list may name them: the next update sets it aside with them)
    await store.put('restart/tabs.json', bytes('{'));
    expect(await reopenAfterRestart(workspace().ws, store, hooks)).toBeNull();
    expect(await names(store)).toEqual(['tabs.json', 'tnew-0.cdxml']);
  });

  it('are set aside when an earlier list is opened; the copies it names, and a half-written file, go', async () => {
    const store = memoryStore();
    await store.put('restart/told-0.cdxml', drawing(2));
    await store.put('restart/tnew-0.cdxml', drawing(3));
    await store.put('restart/.~saving.tnew-1.cdxml', bytes('half'));
    await store.put('restart/tabs.json', list([{ name: 'Example', mode: 'drawing', path: null, copy: 'told-0.cdxml' }]));
    const r = await reopenAfterRestart(workspace().ws, store, hooks);
    expect(r?.opened).toBe(1);
    expect(r?.noTabs).toBeUndefined();
    expect(await names(store)).toEqual([]);
    expect(await aside(store, r!.unlisted)).toEqual(['tnew-0.cdxml']);
  });

  it('are told from copies that couldn’t be opened and stay in the list written again', async () => {
    const store = memoryStore();
    await store.put('restart/told-0.cdxml', drawing(2));
    await store.put('restart/told-1.cdxml', drawing(2));
    await store.put('restart/tnew-0.cdxml', drawing(3));
    const unread: KeepStore = { ...store, get: async (k) => (k === 'restart/told-1.cdxml' ? null : store.get(k)) };
    const tab = (copy: string) => ({ name: copy, mode: 'drawing', path: null, copy });
    await store.put('restart/tabs.json', list([tab('told-0.cdxml'), tab('told-1.cdxml')]));
    const r = await reopenAfterRestart(workspace().ws, unread, hooks);
    expect(r?.failed).toEqual(['told-1.cdxml']);
    expect(await names(store)).toEqual(['tabs.json', 'told-1.cdxml']);
    expect(await aside(store, r!.unlisted)).toEqual(['tnew-0.cdxml']);
  });

  it('stay when the reopened tabs have their recovery copies, and are set aside when a list is given up on', async () => {
    for (const how of ['settle', 'part', 'give up'] as const) {
      const store = memoryStore();
      await store.put('restart/told-0.cdxml', drawing(2));
      await store.put('restart/told-1.cdxml', drawing(2));
      await store.put('restart/tnew-0.cdxml', drawing(3));
      const tab = (copy: string, more = {}) => ({ name: 'Example', mode: 'drawing', path: null, copy, ...more });
      const tabs = [tab('told-0.cdxml', { unsecured: true }), tab('told-1.cdxml', how === 'part' ? {} : { unsecured: true })];
      await store.put('restart/tabs.json', list(tabs, how === 'give up' ? { tries: MAX_TRIES } : {}));
      if (how === 'give up') {
        const r = await reopenAfterRestart(workspace().ws, store, hooks);
        expect(r?.gaveUp).toBe(true);
        expect(r?.unlisted).not.toBe(r?.aside);
        expect(await aside(store, r!.unlisted)).toEqual(['tnew-0.cdxml']);
        expect(await names(store)).toEqual([]);
        continue;
      }
      await settleRestart(store);
      expect(await names(store), how).toEqual(how === 'part' ? ['tabs.json', 'tnew-0.cdxml', 'told-1.cdxml'] : ['tnew-0.cdxml']);
    }
  });
});

describe('an update while a tab goes on changing', () => {
  it('names the tab as not kept when it still changes after the last copy', async () => {
    const store = memoryStore();
    const a = workspace();
    const edit = () => a.host.edit('draw', () => { a.host.addAtom(0, 0); });
    edit();
    // (each time the tab is copied, something is written into it, as a program may through the live link)
    const busy: KeepStore = { ...store, put: async (k, b) => { await store.put(k, b); if (k.endsWith('.cdxml')) edit(); } };
    expect(await keepForRestart(a.ws, busy, hooks, 3000)).toEqual([a.ws.active.name]);
    // (one change made while it is copied is copied again, as before)
    let once = true;
    const calm: KeepStore = { ...store, put: async (k, b) => { await store.put(k, b); if (once && k.endsWith('.cdxml')) { once = false; edit(); } } };
    expect(await keepForRestart(a.ws, calm, hooks, 4000)).toEqual([]);
  });
});
