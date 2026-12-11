// Medium findings from coordination batch #811 (app shell, desktop and settings, 2 of 4).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { SiFiles, recoveryAction } from '../src/si/packed';

describe('SI recovery at start', () => {
  it('offers a working copy whose note can be read but does not say "unsaved", rather than deleting it', async () => {
    const files = new SiFiles(async <T,>(cmd: string): Promise<T> => {
      if (cmd === 'read_text_file') return '{"file": "/me/Example SI.chemsi", "title": "Example SI"}' as T;
      throw new Error(cmd);
    });
    const src = await files.source('/w/1');
    expect(recoveryAction({ working: '/w/1', modified: 0, mine: false, root: '/w/1/Example SI' }, src, new Set())).toBe('offer');
    expect(recoveryAction({ working: '/w/1', modified: 0, mine: false, root: '/w/1/Example SI' }, { ...src!, unsaved: false }, new Set())).toBe('discard');
  });
});

describe('Cropped pictures in exported files', () => {
  // (main.ts is the app's shell and can't be loaded in a test: the export code is checked in its source)
  const src = readFileSync('src/main.ts', 'utf8');
  const body = (head: string) => { const at = src.indexOf(head); expect(at).toBeGreaterThan(0); return src.slice(at, src.indexOf('\n}\n', at)); };
  it('Export Picture as EPS cuts them down to the part shown before writing, as SVG does', () => {
    const b = body('async function exportPicture(');
    const eps = b.slice(b.indexOf('else if (type === EPS)'));
    expect(eps.indexOf('cropPicturesForSvg(')).toBeGreaterThan(0);
    expect(eps.indexOf('cropPicturesForSvg(')).toBeLessThan(eps.indexOf('itemsToEps('));
    expect(eps.slice(0, eps.indexOf('EPS);'))).toMatch(/itemsToEps\(cut\.items/);
  });
  it('Export to PDF cuts them down before writing', () => {
    const b = body('async function exportPdf(');
    expect(b.indexOf('cropPicturesForSvg(')).toBeGreaterThan(0);
    expect(b.indexOf('cropPicturesForSvg(')).toBeLessThan(b.indexOf('writePdf('));
  });
});

describe('Version History in the web version', () => {
  it('gives two files of one name in different folders a history each, and the same file its own key again', async () => {
    const { browserVersionKey } = await import('../src/keep/version-handles');
    const kept: { key: string; handle: never }[] = [];
    const store = { all: async () => kept, put: async (key: string, handle: never) => { kept.push({ key, handle }); } };
    // a file handle as the browser gives it: its name, and whether another handle is the same file
    const handle = (folder: string) => ({ name: 'results.cdxml', folder, isSameEntry: async (o: { folder: string }) => o.folder === folder }) as never;
    const a = handle('A'), b = handle('B');
    const ka = await browserVersionKey(a, 'results.cdxml', store);
    const kb = await browserVersionKey(b, 'results.cdxml', store);
    // (the first keeps the key used before, so the versions kept until now stay with it)
    expect(ka).toBe('browser:results.cdxml');
    expect(kb).not.toBe(ka);
    expect(kb).toMatch(/^browser:[a-z0-9]+:results\.cdxml$/);
    // A opened again in a new handle finds its own key
    expect(await browserVersionKey(handle('A'), 'results.cdxml', store)).toBe(ka);
    expect(await browserVersionKey(handle('B'), 'results.cdxml', store)).toBe(kb);
    // a browser that can't tell handles apart keeps the name
    expect(await browserVersionKey({ name: 'x.cdxml' } as never, 'x.cdxml', store)).toBe('browser:x.cdxml');
  });
});

describe('Saving while a structure is drawn in the drawing’s place', () => {
  it('Save As from a notice is stopped, not only AutoSave, so the one structure is not written over the file', () => {
    const src = readFileSync('src/main.ts', 'utf8');
    const at = src.indexOf('  beforeWrite: async (tab, ref, name, how) =>');
    expect(at).toBeGreaterThan(0);
    const hook = src.slice(at, src.indexOf('\n  },', at));
    expect(hook).toMatch(/if \(!drawingLent\(tab\)\) return keeper\.beforeWrite/);
    expect(hook).toMatch(/return 'stop'/);
    expect(hook).not.toMatch(/how === 'autosaved' && drawingLent/);
  });
});
