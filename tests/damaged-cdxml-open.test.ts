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

function setup(first?: 'cancel' | 'open') {
  const answer = { now: first };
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
    ...(first ? { damagedFile: async (n: string) => { asked.push(n); return answer.now!; } } : {}),
  };
  const host = new Doc();
  const ws = new Workspace(host, hooks);
  return { ws, host, hooks, asked, remembered, opened, answer };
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
  it('a damaged value, entity or stray "<" in what is read ends it there, not in a refusal', () => {
    const at = (bad: string) => readCdxml(whole.replace('<n id="4" p="50 10"/>', bad), { damaged: 'open' });
    // NULs inside an attribute value
    expect(at('<n id="4" p="50\0\0\0 10"/>').doc.atoms.size).toBe(2);
    // an entity that is not one, in an attribute and in text
    expect(at('<n id="4" p="50 10" Foo="&bogus;"/>').doc.atoms.size).toBe(2);
    expect(at('<n id="4" p="50 10"><t><s>a &bogus; b</s></t></n>').doc.atoms.size).toBe(3);  // (the atom before the bad text is kept)
    // a "<" in text that begins no tag
    expect(at('<n id="4" p="50 10"/>a < b<n id="5" p="70 10"/>').doc.atoms.size).toBe(3);
    expect(at('a < b<n id="5" p="70 10"/>').doc.atoms.size).toBe(2);
    for (const bad of ['<n id="4" p="50\0\0\0 10"/>', '<n id="4" Foo="&bogus;"/>', 'a < b']) expect(at(bad).stats.damaged).toBe(true);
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
    // a DOCTYPE, internal subset and all, is one step; an unclosed one with many "][" is quick (CodeQL #66)
    expect(readableStart(`<!DOCTYPE CDXML [<!ENTITY a "b">]><CDXML><page/>`)).toBe('<!DOCTYPE CDXML [<!ENTITY a "b">]><CDXML><page/></CDXML>');
    expect(readableStart(`<!DOCTYPE CDXML [<!ENTITY a "b">] [<!ENTITY c "d">]><CDXML>`)).toBe('<!DOCTYPE CDXML [<!ENTITY a "b">] [<!ENTITY c "d">]><CDXML></CDXML>');
    const t0 = performance.now();
    expect(readableStart(`<!DOCTYPE[${'][' .repeat(40000)}<CDXML>`)).toBeNull();
    expect(readableStart(`${'<!DOCTYPE '.repeat(80000)}<CDXML>`)).toBeNull();
    expect(performance.now() - t0).toBeLessThan(1000);
    // with a test of what reads, the longest start that reads
    const reads = (c: string) => !new DOMParser().parseFromString(c, 'application/xml').getElementsByTagName('parsererror').length;
    expect(readableStart(whole.replace('<n id="4" p="50 10"/>', '<n id="4" Foo="&bogus;"/>'), reads)).toBe(`${head}<n id="2" p="10 10"/><n id="3" p="30 10"/></fragment></page></CDXML>`);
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
    const { ws, host, hooks, remembered, opened, asked, answer } = setup('open');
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
    // (answering Cancel this time: the first tab is not "this file's tab", so the question comes again)
    const n = ws.tabs.length;
    answer.now = 'cancel';
    expect(await ws.openBytes(bytes(cut), 'damaged.cdxml', { kind: 'path', path: file })).toBe(false);
    expect(asked).toEqual(['damaged.cdxml', 'damaged.cdxml']);
    expect(ws.tabs.length).toBe(n);
  });

  it('Open Anyway says what could not be shown, as a whole file does', async () => {
    const { ws, hooks } = setup('open');
    const link = cut.replace('<n id="3"', '<n id="9" NodeType="LinkNode" p="20 10"/><n id="3"');
    await ws.openBytes(bytes(link), 'damaged.cdxml', { kind: 'path', path: file });
    const said = (hooks.flash as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0])).join('\n');
    expect(said).toMatch(/Not shown yet: 1 LinkNode node/);
    expect(said).toMatch(/incomplete/);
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
