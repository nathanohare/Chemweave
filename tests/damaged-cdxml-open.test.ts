// @vitest-environment jsdom
//
// A CDXML file that was cut off (a failed copy or sync) is not opened quietly as part of the drawing:
// File ▸ Open says it is damaged and asks Cancel or Open Anyway. Opened anyway, what could be read
// is a new, unsaved drawing under another name, with a warning that it is incomplete, so a plain
// Save can't write the incomplete drawing over the original. Files here are built in the test from
// the CDXML format's own elements (CDXML: CambridgeSoft/Revvity "CDX File Format" pages); nothing
// comes from ChemDraw.

import { describe, it, expect, vi } from 'vitest';

const errors = vi.hoisted(() => [] as string[]);
vi.mock('../src/io/files', async (orig) => ({ ...(await orig<typeof import('../src/io/files')>()), showError: async (m: string) => { errors.push(m); } }));

import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { readCdxml, readableStart, DamagedCdxml } from '../src/io/cdxml';

const measure = (t: string, s: number) => t.length * s * 0.5;
const head = '<?xml version="1.0" encoding="UTF-8" ?><CDXML BondLength="14.40"><page id="500"><fragment id="1">';
const whole = `${head}<n id="2" p="10 10"/><n id="3" p="30 10"/><n id="4" p="50 10"/><b id="5" B="2" E="3"/></fragment></page></CDXML>`;
const bytes = (s: string) => new TextEncoder().encode(s);
/** Cut off inside the third atom's tag. */
const cut = whole.slice(0, whole.indexOf('<n id="4"') + 12);

function setup(answer?: 'cancel' | 'open') {
  const asked: string[] = [];
  const remembered: string[] = [];
  const opened: unknown[] = [];
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: vi.fn(),
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no sheets'); }, write: async () => '' },
    documents: { read: async () => { throw new Error('no documents'); }, write: async () => new Uint8Array() },
    remember: (p) => remembered.push(p),
    opened: (t) => opened.push(t),
    ...(answer ? { damagedFile: async (n: string) => { asked.push(n); return answer; } } : {}),
  };
  const host = new Doc();
  const ws = new Workspace(host, hooks);
  return { ws, host, hooks, asked, remembered, opened };
}

describe('reading what can be read of a damaged CDXML file', () => {
  it('a file cut off is refused by default, with a kind of error a caller can recognize', () => {
    expect(() => readCdxml(cut)).toThrow(DamagedCdxml);
    expect(() => readCdxml(cut)).toThrow(/damaged/);
  });
  it('opened anyway, the atoms before the cut are read and the file is marked damaged', () => {
    const r = readCdxml(cut, { damaged: 'open' });
    expect(r.doc.atoms.size).toBe(2);
    expect(r.stats.damaged).toBe(true);
  });
  it('a file that is whole is not marked damaged, and padding after its end is not damage', () => {
    expect(readCdxml(whole, { damaged: 'open' }).stats.damaged).toBeUndefined();
    const padded = readCdxml(whole + '\0\0\0', { damaged: 'open' });
    expect(padded.doc.atoms.size).toBe(3);
    expect(padded.stats.damaged).toBeUndefined();
  });
  it('a file with a stretch of NULs in it is read as far as the stretch', () => {
    const r = readCdxml(whole.replace('<n id="4" p="50 10"/>', '\0\0\0\0<n id="4" p="50 10"/>'), { damaged: 'open' });
    expect(r.doc.atoms.size).toBe(2);
    expect(r.stats.damaged).toBe(true);
  });
  it('a closing tag that does not match ends what is read', () => {
    const r = readCdxml(whole.replace('<n id="4" p="50 10"/>', '</page><n id="4" p="50 10"/>'), { damaged: 'open' });
    expect(r.doc.atoms.size).toBe(2);
  });
  it('a file with no CDXML element, or one cut before the first, still says what it is', () => {
    expect(() => readCdxml('hello', { damaged: 'open' })).toThrow(/does not look like a CDXML file/);
    expect(() => readCdxml('<?xml version="1.0"?><CDXML BondLeng', { damaged: 'open' })).toThrow(DamagedCdxml);
  });
  it('the readable start has its open elements closed', () => {
    expect(readableStart(cut)).toBe(`${head}<n id="2" p="10 10"/><n id="3" p="30 10"/></fragment></page></CDXML>`);
    expect(readableStart('hello')).toBeNull();
  });
});

describe('File ▸ Open on a damaged CDXML file', () => {
  const file = '/w/damaged.cdxml';

  it('says nothing is opened and tells why when there is no one to ask', async () => {
    const { ws } = setup();
    const n = ws.tabs.length;
    errors.length = 0;
    expect(await ws.openBytes(bytes(cut), 'damaged.cdxml', { kind: 'path', path: file })).toBe(false);
    expect(ws.tabs.length).toBe(n);
    expect(errors.join()).toMatch(/damaged/);
  });

  it('Cancel opens nothing and says nothing more', async () => {
    const { ws, asked, remembered } = setup('cancel');
    const n = ws.tabs.length;
    errors.length = 0;
    expect(await ws.openBytes(bytes(cut), 'damaged.cdxml', { kind: 'path', path: file })).toBe(false);
    expect(asked).toEqual(['damaged.cdxml']);
    expect(ws.tabs.length).toBe(n);
    expect(errors).toEqual([]);
    expect(remembered).toEqual([]);
  });

  it('Open Anyway opens what could be read as a new unsaved drawing, with a warning, that Save does not write over the file', async () => {
    const { ws, host, hooks, remembered, opened } = setup('open');
    errors.length = 0;
    expect(await ws.openBytes(bytes(cut), 'damaged.cdxml', { kind: 'path', path: file })).toBe(true);
    const t = ws.active;
    expect(host.atoms.size).toBe(2);
    expect(t.name).toBe('damaged (Recovered).cdxml');
    expect(t.ref).toEqual({ kind: 'none' });
    expect(t.dirty).toBe(true);
    // a plain Save asks where to save (it is not an in-place save), and AutoSave leaves it alone
    expect(ws.savesInPlace(t)).toBe(false);
    expect(ws.canAutoSave(t)).toBe(false);
    // not in Recent, and not tied to the original file
    expect(remembered).toEqual([]);
    expect(opened).toEqual([]);
    const said = (hooks.flash as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0])).join('\n');
    expect(said).toMatch(/damaged/);
    expect(said).toMatch(/incomplete/);
    expect(said).toMatch(/Save asks for a new name/);
    expect(errors).toEqual([]);
    // opening the same file again asks again (it is not the open tab's file)
    const again = setup('cancel');
    expect(await again.ws.openBytes(bytes(cut), 'damaged.cdxml', { kind: 'path', path: file })).toBe(false);
  });

  it('a whole file opens as before, with no question', async () => {
    const { ws, asked, remembered, host } = setup('cancel');
    expect(await ws.openBytes(bytes(whole), 'fine.cdxml', { kind: 'path', path: '/w/fine.cdxml' })).toBe(true);
    expect(asked).toEqual([]);
    expect(host.atoms.size).toBe(3);
    expect(ws.active.name).toBe('fine.cdxml');
    expect(remembered).toEqual(['/w/fine.cdxml']);
  });

  it('Open Anyway on a file with nothing readable shows the old message', async () => {
    const { ws } = setup('open');
    const n = ws.tabs.length;
    errors.length = 0;
    expect(await ws.openBytes(bytes('<?xml version="1.0"?><CDXML BondLeng'), 'tiny.cdxml', { kind: 'path', path: '/w/tiny.cdxml' })).toBe(false);
    expect(ws.tabs.length).toBe(n);
    expect(errors.join()).toMatch(/damaged/);
  });
});
