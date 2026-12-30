// @vitest-environment jsdom
//
// Fixes from a review of stability: one describe per Fixed line of changes/stability-2760.md about the slide show, the
// library, Find Structure in Files and workspaces. Everything read is made here; no chemistry values.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const disk = new Map<string, Uint8Array>();
const reads: string[] = [];
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown) => {
    const a = args as Record<string, string>;
    if (cmd === 'read_binary_file') {
      reads.push(a.path);
      const b = disk.get(a.path);
      if (!b) throw new Error('not found');
      return b.slice().buffer;
    }
    if (cmd === 'path_exists' || cmd === 'path_found') return disk.has(a.path);
    if (cmd === 'file_stamp') { const f = disk.get(a.path); return f ? { modified: 1, size: f.length } : null; }
    throw new Error('unexpected ' + cmd);
  },
}));
// (reading a recording waits for the test to say how it went)
const reading = vi.hoisted(() => ({ done: null as null | ((ok: boolean) => void) }));
vi.mock('../src/deck/narration', async (orig) => ({
  ...(await orig<typeof import('../src/deck/narration')>()),
  recordingToWav: () => new Promise((resolve, reject) => { reading.done = (ok) => (ok ? resolve({ bytes: new Uint8Array([1, 2, 3, 4]), seconds: 3 }) : reject(new Error('unreadable'))); }),
}));

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { shownDeck } from '../src/deck/shown-deck';
import { keepRehearsal } from '../src/ui/keep-rehearsal';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { cleanCompound, emptyLibrary, libraryText, parseLibrary, type LibCompound, type LibraryData } from '../src/library/library';
import { emptyIndex, searchFiles } from '../src/library/file-index';
import { FindInFilesWindow, type FindInFilesHost } from '../src/ui/find-in-files';
import { newDocument } from '../src/document/document';
import { workspaceText } from '../src/io/workspace-file';
import { Workspace, type WorkspaceHooks } from '../src/workspace';

(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
const measure = (t: string, s: number) => t.length * s * 0.5;
beforeEach(() => { disk.clear(); reads.length = 0; reading.done = null; localStorage.clear(); document.body.replaceChildren(); });

describe('narration recorded while Slide Master view is opened', () => {
  const show = () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('blank'); d.addSlide('blank');
    d.go(0);
    const flash = vi.fn();
    const kept = keepRehearsal({ times: new Map([[2, 9]]), recordings: new Map([[2, new Blob(['x'])]]), total: 9 }, shownDeck(d)!, { isOpen: () => true, flash, changed: () => undefined });
    return { d, kept, said: () => String(flash.mock.calls.at(-1)?.[0]) };
  };
  it('is kept on its slide', async () => {
    const { d, kept, said } = show();
    await vi.waitFor(() => expect(reading.done).not.toBeNull());
    d.openMasterView();
    reading.done!(true);
    await kept;
    d.closeMasterView();
    expect(d.slides).toHaveLength(3);
    expect(d.slides[2].transition?.advanceAfter).toBe(9);
    expect([...d.docOf(2).shapes.values()].some((s) => s.video?.narration)).toBe(true);
    expect(said()).not.toContain('deleted');
  });
  it('is said not to be kept when it could not be read', async () => {
    const { kept, said } = show();
    await vi.waitFor(() => expect(reading.done).not.toBeNull());
    reading.done!(false);
    await kept;
    expect(said()).toContain('The narration of slide 3 could not be read');
    expect(said()).not.toContain('microphone');
  });
});

const cpd = (id: string, label: string, modified: number): LibCompound => cleanCompound({ id, smiles: 'CCO', molfile: '', label, modified, added: 1 })!;
function place(data: LibraryData | null) {
  const p = {
    text: data && libraryText(data), away: false, reads: 0,
    async read() { p.reads++; if (p.away) throw new Error('the drive is away'); return p.text; },
    async write(t: string) { p.text = t; },
    async readFile() { return null; }, async writeFile() {}, async removeFile() {},
    async where() { return 'memory'; }, async filePath() { return null; },
  };
  return p as unknown as typeof p & LibraryPlace;
}

describe('a library change where another computer’s clock is ahead', () => {
  const ahead = Date.now() + 3_600_000;
  it('is kept: an edit, a deletion and an item put back', async () => {
    const p = place({ ...emptyLibrary(), compounds: [cpd('a', 'first', ahead), cpd('b', 'second', ahead)], deleted: { c: ahead } });
    const lib = new Library(p, 0);
    await lib.load();
    const now = Date.now();
    lib.change((l) => ({ ...l, compounds: [...l.compounds.map((c) => (c.id === 'a' ? { ...c, label: 'renamed', modified: now } : c)), cpd('c', 'back', now)] }));
    lib.change((l) => ({ ...l, compounds: l.compounds.filter((c) => c.id !== 'b'), deleted: { ...l.deleted, b: now } }));
    await lib.flush();
    const got = parseLibrary(p.text!);
    expect(got.compounds.map((c) => c.label).sort()).toEqual(['back', 'renamed']);
  });
});

describe('a library change where another computer’s clock is ahead, not read here yet', () => {
  it('is kept: an edit and a deletion; a change made there at a time gone by still wins', async () => {
    const p = place({ ...emptyLibrary(), compounds: [cpd('a', 'first', 5), cpd('b', 'second', 5), cpd('c', 'third', 5)] });
    const lib = new Library(p, 60_000);
    await lib.load();
    const now = Date.now(), ahead = now + 3_600_000;
    p.text = libraryText({ ...emptyLibrary(), compounds: [cpd('a', 'theirs', ahead), cpd('b', 'theirs', ahead), cpd('c', 'theirs', now - 1000)] });
    lib.change((l) => ({ ...l, compounds: l.compounds.filter((c) => c.id !== 'b').map((c) => (c.id === 'a' ? { ...c, label: 'mine', modified: now } : c.id === 'c' ? { ...c, label: 'mine', modified: now - 2000 } : c)), deleted: { ...l.deleted, b: now } }));
    await lib.flush();
    expect(parseLibrary(p.text!).compounds.map((c) => `${c.id} ${c.label}`).sort()).toEqual(['a mine', 'c theirs']);
  });
});

describe('a library on a drive that was away', () => {
  it('is read once the drive is back, with what was added meanwhile', async () => {
    const p = place({ ...emptyLibrary(), compounds: [cpd('a', 'there', 5)] });
    p.away = true;
    const lib = new Library(p, 60_000);
    await lib.load();
    expect(lib.problem).not.toBe('');
    lib.change((l) => ({ ...l, compounds: [cpd('b', 'here', 6)] }));
    p.away = false;
    // (not tried again at each of many asks in a row)
    const tries = p.reads;
    await lib.load();
    expect(p.reads).toBe(tries);
    const later = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 6000);
    await lib.load();
    later.mockRestore();
    expect(lib.now.compounds.map((c) => c.label).sort()).toEqual(['here', 'there']);
    // (and not read again after that)
    const n = p.reads;
    await lib.load();
    expect(p.reads).toBe(n);
    await lib.flush();
  });
});

describe('the References window', () => {
  it('has the library read for it wherever it is opened from', () => {
    // (main.ts starts the app when imported, so its source is read)
    const main = readFileSync(join(__dirname, '../src/main.ts'), 'utf8');
    const opens = [...main.matchAll(/referencesWindow\.open\(/g)].map((m) => main.slice(Math.max(0, m.index - 40), m.index));
    expect(opens.length).toBeGreaterThan(0);
    for (const before of opens) expect(before).toContain('void useLibrary();');
  });
});

describe('Find Structure in Files over many files or finds', () => {
  const files = (n: number) => Array.from({ length: n }, (_, i) => ({ path: `/f/${i}.cdxml`, size: 10, modified: 1000 }));
  it('hears Stop while files read before are gone through', async () => {
    let stop = false;
    let clock = 0;
    const time = vi.spyOn(performance, 'now').mockImplementation(() => (clock += 10));
    try {
      setTimeout(() => { stop = true; });
      const got = await searchFiles(files(5000), 'CC', 'exact', emptyIndex(), {
        read: async () => new Uint8Array(1), found: async () => [], smiles: async (m) => m, contains: async (_q, s) => s.map(() => true), stopped: () => stop,
      });
      expect(got.stopped).toBe(true);
    } finally { time.mockRestore(); }
  });
  it('lists the first thousand, with Show More, and keeps its rows when one is selected', async () => {
    const host: FindInFilesHost = {
      flash: () => {}, pickFolder: async () => null, listFolder: async () => ({ files: files(1500), complete: true }), selected: async () => 'nothing selected', toSmiles: async (t) => t,
      deps: { read: async (p) => new TextEncoder().encode(p), found: async () => [{ spot: { kind: 'drawing' as const }, atoms: [1], molblock: 'CCO' }], smiles: async (m) => m, contains: async (_q, s) => s.map(() => true) },
      index: { read: async () => emptyIndex(), write: async () => {} }, open: async () => {}, lastFolder: { get: () => '/f', set: () => {} },
    };
    const w = new FindInFilesWindow(host);
    await w.open();
    const q = document.querySelector<HTMLInputElement>('input[aria-label=Structure]')!;
    q.value = 'CCO';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector<HTMLButtonElement>('.refs-buttons button.primary')!.click();
    const rows = () => [...document.querySelectorAll<HTMLTableRowElement>('.find-table tbody tr')];
    await vi.waitFor(() => expect(rows().at(-1)?.textContent).toContain('Show More (500 left)'), 10_000);
    expect(rows()).toHaveLength(1001);
    const second = rows()[1];
    second.click();
    rows()[2].click();
    expect(rows()[1]).toBe(second);
    expect(rows().filter((r) => r.classList.contains('picked'))).toEqual([rows()[2]]);
    rows().at(-1)!.querySelector('button')!.click();
    expect(rows()).toHaveLength(1500);
    expect(rows()[2].classList.contains('picked')).toBe(true);
  }, 20_000);
});

describe('a workspace that lists one picture many times', () => {
  it('opens it once, however its path is written', async () => {
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } }, measure,
      sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
      documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
    };
    const ws = new Workspace(new Doc(), hooks);
    for (const at of ['/w/a.png', '/w/./a.png', '/w/x/../a.png']) disk.set(at, new Uint8Array([1]));
    const files = Array.from({ length: 60 }, (_, i) => ({ file: ['a.png', './a.png', 'x/../a.png'][i % 3] }));
    await ws.openWorkspace(workspaceText({ tabs: files, active: 0 }), '/w/All.ciworkspace');
    expect(reads.filter((p) => p.endsWith('a.png'))).toHaveLength(1);
  });
});
