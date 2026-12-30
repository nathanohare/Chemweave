// SI projects kept as one file (.chemsi): the parts that run in the page (src/si/packed.ts). The
// packing itself is the desktop app's (src-tauri/src/si_file.rs, with its own cargo tests).

import { describe, expect, it } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { SiProject } from '../src/si/project';
import { ChangeCounter, SiFiles, asSiFile, recoveryAction, counterOf, isSiFile, joinPath, packSkips, siFileStem, unsavedChange } from '../src/si/packed';

describe('SI project file names', () => {
  it('knows project files and zips from folders', () => {
    expect(isSiFile('C:\\Users\\me\\NaBH4 SI.chemsi')).toBe(true);
    expect(isSiFile('/home/me/NaBH4 SI.CHEMSI')).toBe(true);
    expect(isSiFile('/home/me/snapshot.zip')).toBe(true);
    expect(isSiFile('/home/me/NaBH4 SI')).toBe(false);
    expect(isSiFile('/home/me/v1.2/NaBH4 SI')).toBe(false);
  });
  it('saves a zip as a .chemsi beside it', () => {
    expect(asSiFile('/a/b/snap.zip')).toBe('/a/b/snap.chemsi');
    expect(asSiFile('/a/b/x.chemsi')).toBe('/a/b/x.chemsi');
    expect(asSiFile('/a/b/x')).toBe('/a/b/x.chemsi');
    expect(siFileStem('C:\\a\\Quinoline C4.chemsi')).toBe('Quinoline C4');
    expect(joinPath('C:\\data\\si-working\\1', 'source.json')).toBe('C:\\data\\si-working\\1\\source.json');
    expect(joinPath('/data/si-working/1/', 'source.json')).toBe('/data/si-working/1/source.json');
  });
});

describe('unsaved changes', () => {
  it('leaves out the lock, build/, the check cache and the Word snapshot', () => {
    expect(unsavedChange('.lock')).toBe(false);
    expect(unsavedChange('build/chemweave-undo/x')).toBe(false);
    expect(unsavedChange('manuscript/check.json')).toBe(false);
    expect(unsavedChange('NaBH4 SI (Snapshot).docx')).toBe(false);
    expect(unsavedChange('project.json')).toBe(true);
    expect(unsavedChange('sections/01_x/section.json')).toBe(true);
    expect(unsavedChange('trash/2026/entry.json')).toBe(true);
    expect(packSkips(['project.json', 'NaBH4 SI (Snapshot).docx', 'sections'])).toEqual(['NaBH4 SI (Snapshot).docx']);
  });

  it('counts each change to the project, and none to its own working files', async () => {
    const inner = new MemoryFolder('w');
    const c = new ChangeCounter(inner);
    let told = 0;
    c.onChange = () => { told++; };
    expect(c.dirty).toBe(false);
    await c.writeText('.lock', 'me');
    await c.writeText('build/x.txt', 'x');
    expect(c.dirty).toBe(false);
    await c.writeText('project.json', '{}');
    await c.writeBytes('sections/a/s.pdf', new Uint8Array([1]));
    await c.move('sections/a/s.pdf', 'trash/1/s.pdf');
    await c.removeTrash('trash/1');
    expect(c.changes).toBe(4);
    expect(told).toBe(4);
    expect(c.dirty).toBe(true);
    c.saved = c.changes;
    expect(c.dirty).toBe(false);
    // a change that fails still counts (part of it may have been made)
    await expect(c.move('missing', 'trash/2')).rejects.toThrow();
    expect(c.dirty).toBe(true);
  });

  it('is found under the Undo history, and a project opened on it guards writes as before', async () => {
    const inner = new MemoryFolder('Example SI');
    const c = new ChangeCounter(inner);
    const j = new JournalFolder(c);
    expect(counterOf(j)).toBe(c);
    expect(counterOf(inner)).toBe(null);
    const p = await SiProject.create(j, 'Example SI');
    expect(c.dirty).toBe(true);
    // the guard the project sets reaches the folder at the bottom
    expect(typeof inner.beforeChange).toBe('function');
    p.readOnly = true;
    await expect(j.writeText('project.json', '{}')).rejects.toThrow();
  });
});

describe('the desktop app’s side', () => {
  it('reads what source.json says, and is safe with what it does not', async () => {
    const written = new Map<string, string>();
    const files = new SiFiles(async <T,>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
      if (cmd === 'write_text_file') { written.set(String(args!.path), String(args!.contents)); return undefined as T; }
      if (cmd === 'read_text_file') {
        const got = written.get(String(args!.path));
        if (got === undefined) throw new Error('no such file (os error 2)');
        return got as T;
      }
      throw new Error(cmd);
    });
    const w = { working: '/data/si-working/1', root: '/data/si-working/1/NaBH4 SI' };
    await files.note(w, { file: '/me/NaBH4 SI.chemsi', title: 'NaBH4 SI', opened: '2026-11-24T22:00:00Z', unsaved: true, stamp: { modified: 5, size: 7 }, root: w.root });
    expect(await files.source(w.working)).toEqual({ file: '/me/NaBH4 SI.chemsi', title: 'NaBH4 SI', opened: '2026-11-24T22:00:00Z', unsaved: true, stamp: { modified: 5, size: 7 }, root: w.root, at: expect.any(Number) });
    expect(await files.source('/data/si-working/2')).toBe(null);
    written.set('/data/si-working/3/source.json', '{"file": 4, "unsaved": "yes", "stamp": {"modified": "x"}}');
    // (an "unsaved" that isn't false may hide unsaved changes: offered, not deleted)
    expect(await files.source('/data/si-working/3')).toEqual({ file: null, title: '', opened: '', unsaved: true, stamp: null, root: '' });
  });
});

describe('working copies found at start', () => {
  const src = (unsaved: boolean) => ({ file: '/me/a.chemsi', title: 'A', opened: '', unsaved, stamp: null, root: '/w/1/A' });
  it('never touches one this run made or has open', () => {
    expect(recoveryAction({ working: '/w/1', modified: 0, mine: true, root: '/w/1/A' }, null, new Set())).toBe('skip');
    expect(recoveryAction({ working: '/w/1', modified: 0, mine: false, root: '/w/1/A' }, src(true), new Set(['/w/1']))).toBe('skip');
  });
  it('offers changes back, even when the note is missing or unreadable', () => {
    expect(recoveryAction({ working: '/w/1', modified: 0, mine: false, root: '/w/1/A' }, src(true), new Set())).toBe('offer');
    expect(recoveryAction({ working: '/w/1', modified: 0, mine: false, root: '/w/1/A' }, null, new Set())).toBe('offer');
  });
  it('deletes copies with nothing to recover', () => {
    expect(recoveryAction({ working: '/w/1', modified: 0, mine: false, root: '/w/1/A' }, src(false), new Set())).toBe('discard');
    expect(recoveryAction({ working: '/w/1', modified: 0, mine: false, root: '' }, src(false), new Set())).toBe('discard');
  });
  it('never deletes a copy whose project folder is not found unless its note says everything was saved', () => {
    expect(recoveryAction({ working: '/w/1', modified: 0, mine: false, root: '' }, src(true), new Set())).toBe('skip');
    // no note, or one that can't be read: it may be an unpack cut short, or the only copy of changes
    // whose project folder was moved or renamed; it can't be opened as a project, so it is kept
    expect(recoveryAction({ working: '/w/1', modified: 0, mine: false, root: '' }, null, new Set())).toBe('skip');
  });
});

describe('working copies with no project folder and no note', () => {
  const DAY = 24 * 3600 * 1000, NOW = Date.UTC(2026, 10, 30);
  const none = (modified: number) => ({ working: '/w/1', modified, mine: false, root: '' });
  it('are deleted once their folder is more than 14 days old, so they are not kept forever', () => {
    expect(recoveryAction(none(NOW - 15 * DAY), null, new Set(), NOW)).toBe('discard');
  });
  it('are kept while newer, or when the folder\'s time isn\'t known', () => {
    expect(recoveryAction(none(NOW - 13 * DAY), null, new Set(), NOW)).toBe('skip');
    expect(recoveryAction(none(0), null, new Set(), NOW)).toBe('skip');
  });
  it('never deletes one whose note says it has unsaved changes, however old', () => {
    const src = { file: '/me/a.chemsi', title: 'A', opened: '', unsaved: true, stamp: null, root: '' };
    expect(recoveryAction(none(NOW - 400 * DAY), src, new Set(), NOW)).toBe('skip');
  });
});

describe('snapshots of a project file', () => {
  it('go beside the file, not into it', async () => {
    const { setSnapshotFolder } = await import('../src/si/snapshot-docx');
    const { saveSnapshot } = await import('../src/si/snapshot');
    const work = new MemoryFolder('/data/si-working/1/NaBH4 SI');
    const p = await SiProject.create(work, 'NaBH4 SI');
    p.file = '/me/SI/NaBH4 SI.chemsi';
    const beside = new MemoryFolder('/me/SI');
    setSnapshotFolder(p, beside);
    const path = await saveSnapshot(p, 'submitted', new Date(2026, 10, 24, 16, 5, 9));
    expect(path).toBe('NaBH4 SI Snapshots/2026-11-24_160509_submitted.zip');
    expect(beside.files.has(path)).toBe(true);
    expect([...work.files.keys()].some((k) => k.startsWith('snapshots/'))).toBe(false);
  });
});
