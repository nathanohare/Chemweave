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

  it('one with no project folder and such a note is kept however old: the note may hold the only copy of changes', async () => {
    const files = new SiFiles(async <T,>(cmd: string): Promise<T> => {
      if (cmd === 'read_text_file') return '{"title": "Example SI"}' as T;
      throw new Error(cmd);
    });
    const src = await files.source('/w/2');
    const now = Date.UTC(2026, 0, 31), old = Date.UTC(2026, 0, 1);
    expect(recoveryAction({ working: '/w/2', modified: old, mine: false, root: '' }, src, new Set(), now)).toBe('skip');
    // (one with no note at all is still deleted once it is old)
    expect(recoveryAction({ working: '/w/2', modified: old, mine: false, root: '' }, null, new Set(), now)).toBe('discard');
  });
});

describe('Cropped pictures in exported files', () => {
  // (main.ts is the app's shell and can't be loaded in a test: the export code is checked in its source)
  const src = readFileSync('src/main.ts', 'utf8');
  const body = (head: string) => { const at = src.indexOf(head); expect(at).toBeGreaterThan(0); return src.slice(at, src.indexOf('\n}\n', at)); };
  it('Export Picture as EPS cuts them down to the part shown before writing, as SVG does', () => {
    const b = body('async function exportPicture(');
    const eps = b.slice(b.indexOf('else if (type === EPS)'));
    expect(eps.indexOf('cropPagesForSvg(')).toBeGreaterThan(0);
    expect(eps.indexOf('cropPagesForSvg(')).toBeLessThan(eps.indexOf('itemsToEps('));
    expect(eps.slice(0, eps.indexOf('EPS);'))).toMatch(/cropPagesForSvg\(\[p\][^]*itemsToEps\(p\.items/);
  });
  it('Export to PDF cuts them down before writing', () => {
    const b = body('async function exportPdf(');
    // (each page's, by the helper Print uses too: svg.ts cropPagesForSvg)
    expect(b.indexOf('cropPagesForSvg(')).toBeGreaterThan(0);
    expect(b.indexOf('cropPagesForSvg(')).toBeLessThan(b.indexOf('writePdf('));
    // (inside the try: a picture too big to cut gives a message, not a progress window left open)
    expect(b.lastIndexOf('try {', b.indexOf('cropPagesForSvg('))).toBeGreaterThan(b.indexOf('watch?.show()'));
    // (a picture's pixels are let go after its last cropped copy, not all held until the file is written)
    const svg = readFileSync('src/render/svg.ts', 'utf8');
    const helper = svg.slice(svg.indexOf('export async function cropPagesForSvg('));
    expect(helper.slice(0, helper.indexOf('\n}\n'))).toMatch(/if \(left > 0\) read\.set\(src, got\); else read\.delete\(src\);/);
    expect(helper).toContain('cropPicturesForSvg(');
  });
  it('keeps a cropped picture at its own resolution, above 300 dpi', async () => {
    const { cropPicturesForSvg } = await import('../src/render/svg');
    // a 1 x 1 inch picture (72 pt) of 600 x 600 pixels, its left half cropped: 300 pixels wide shown in 36 pt
    const w = 600, rgba = new Uint8Array(w * w * 4).fill(255);
    const it = { kind: 'image', x: 0, y: 0, w: 36, h: 72, src: 'data:x', crop: { l: 0.5, t: 0, r: 0, b: 0 } } as never;
    const cut = await cropPicturesForSvg([it], async () => ({ w, h: w, rgba }));
    const png = atob((cut.items[0] as { src: string }).src.split(',')[1]);
    // (the PNG's width, bytes 16 to 19 of its header)
    const width = (png.charCodeAt(16) << 24) | (png.charCodeAt(17) << 16) | (png.charCodeAt(18) << 8) | png.charCodeAt(19);
    expect(width).toBe(300);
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

  it('two files of the same name saved at the same moment still get a history each, and one file asked twice at once is kept once', async () => {
    const { browserVersionKey } = await import('../src/keep/version-handles');
    const kept: { key: string; handle: never }[] = [];
    const slow = () => new Promise((r) => setTimeout(r, 5));
    const store = { all: async () => { await slow(); return [...kept]; }, put: async (key: string, handle: never) => { await slow(); kept.push({ key, handle }); } };
    const handle = (where: string) => ({ name: 'data.cdxml', where, isSameEntry: async (o: { where?: string }) => o.where === where }) as never;
    const a = handle('A'), b = handle('B');
    const [ka, ka2, kb] = await Promise.all([browserVersionKey(a, 'data.cdxml', store), browserVersionKey(a, 'data.cdxml', store), browserVersionKey(b, 'data.cdxml', store)]);
    expect(ka).toBe(ka2);
    expect(kb).not.toBe(ka);
    expect(kept).toHaveLength(2);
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
