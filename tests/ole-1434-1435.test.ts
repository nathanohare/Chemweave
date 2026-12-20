// @vitest-environment jsdom
//
// Drawings copied to and edited for Word and PowerPoint on Windows.
// - A drawing copied in the Windows app as an object for Word and PowerPoint ("Embed Source") goes
//   without plain text beside it: PowerPoint pastes plain text before an object, so the drawing came
//   in as a text box of its SMILES. The SMILES still goes as the "SMILES" format, which Paste SMILES
//   reads. The object holds its picture, which Word and PowerPoint draw it from (coordinators #1434).
// - Word's calls reach the drawings on the thread that keeps them (coordinators #1435).
// The desktop app's clipboard commands are stood in for here; the Windows code itself (COM) runs
// only on Windows, so for it the source is read (its byte layouts are tested in ole_pres.rs).
// Ethanol, SMILES CCO (PubChem CID 702).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { writes, board } = vi.hoisted(() => {
  // the desktop app on Windows
  Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chemweave', configurable: true });
  return { writes: [] as Uint8Array[], board: new Map<string, Uint8Array>() };
});

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: unknown) => {
    if (cmd === 'clipboard_write') { writes.push(new Uint8Array(args as Uint8Array)); return null; }
    if (cmd === 'clipboard_read') {
      const { packFormats } = await import('../src/io/clipboard');
      const name = (args as { names: string[] }).names.find((n) => board.has(n));
      return name ? packFormats([[name, board.get(name)!]]).buffer : new ArrayBuffer(0);
    }
    return null;
  },
}));

// (jsdom has no canvas: the bitmap beside the metafile is stood in for)
vi.mock('../src/render/picture', async (orig) => ({
  ...(await orig<typeof import('../src/render/picture')>()),
  pictureCanvas: () => ({ canvas: { width: 1, height: 1 }, dpi: 300 }),
  canvasDib: () => new Uint8Array(44),
}));

import { copyDrawing, nativeClipboard, readClipboardText, setSmilesMaker, setWordObjects, unpackFormats } from '../src/io/clipboard';
import { Doc } from '../src/model';

function ethanol(): Doc {
  const d = new Doc();
  d.bulk(() => {
    const c1 = d.addAtom(0, 0), c2 = d.addAtom(12.5, -7.2), o = d.addAtom(25, 0, 8);
    d.addBond(c1.id, c2.id); d.addBond(c2.id, o.id);
  });
  return d;
}

async function copiedFormats(objects: boolean): Promise<Map<string, string>> {
  setWordObjects(objects);
  setSmilesMaker(async () => 'CCO');
  writes.length = 0;
  await copyDrawing(ethanol(), null);
  expect(writes).toHaveLength(1);
  return new Map(unpackFormats(writes[0]).map(([n, d]) => [n, new TextDecoder().decode(d)]));
}

describe('a drawing copied as an object for Word and PowerPoint (coordinators #1434)', () => {
  beforeEach(() => board.clear());

  it('is the Windows app here', () => expect(nativeClipboard).toBe(true));

  it('goes with its SMILES as "SMILES" but not as plain text, so PowerPoint pastes the object', async () => {
    const f = await copiedFormats(true);
    expect(f.has('Embed Source')).toBe(true);
    expect(f.get('SMILES')).toBe('CCO');
    expect(f.has('CF_UNICODETEXT')).toBe(false);
    // the picture still goes, after the object
    const names = [...f.keys()];
    expect(names.indexOf('CF_ENHMETAFILE')).toBeGreaterThan(names.indexOf('Embed Source'));
  });

  it('keeps the plain text when no object goes (the object type not registered)', async () => {
    const f = await copiedFormats(false);
    expect(f.has('Embed Source')).toBe(false);
    expect(f.get('CF_UNICODETEXT')).toBe('CCO');
    expect(f.get('SMILES')).toBe('CCO');
  });

  it('Paste SMILES reads the "SMILES" format when there is no plain text', async () => {
    board.set('SMILES', new TextEncoder().encode('CCO\0\0'));
    expect(await readClipboardText()).toBe('CCO');
    // plain text, when there is some, comes first (benzene, PubChem CID 241)
    board.set('CF_UNICODETEXT', new TextEncoder().encode('c1ccccc1'));
    expect(await readClipboardText()).toBe('c1ccccc1');
  });
});

const rust = (f: string): string => readFileSync(join(__dirname, '..', 'src-tauri/src', f), 'utf8').replace(/\r\n/g, '\n');
/** A Rust function's text, from its `fn name(` to the next line that closes at its indent. */
function rustFn(src: string, name: string): string {
  const fn = src.indexOf(`fn ${name}(`);
  expect(fn, name).toBeGreaterThan(-1);
  const at = src.lastIndexOf('\n', fn);
  const indent = src.slice(at + 1, fn).replace(/\S.*$/, '');
  const end = src.indexOf(`\n${indent}}`, fn);
  return src.slice(at, end);
}

describe('the object copied for Word and PowerPoint carries its picture (coordinators #1434)', () => {
  it('the clipboard\'s object is written with the picture beside it as a presentation stream', () => {
    const embed = rustFn(rust('ole.rs'), 'embed_source');
    expect(embed).toMatch(/fn embed_source\(cdxml: &\[u8\], emf: &\[u8\]\)/);
    expect(embed).toContain('write_picture(&stg, emf)');
    expect(rustFn(rust('ole.rs'), 'write_picture')).toContain('ole_pres::presentation(ole_pres::CF_METAFILEPICT');
    // the metafile copied beside it is the picture handed to it
    expect(rust('clipboard.rs')).toMatch(/n == "CF_ENHMETAFILE"[^\n]*\n[^\n]*embed_source\(data, emf\)/);
  });
  it('an object opened from a document reads its picture and size back, so it answers with a size', () => {
    const src = rust('ole.rs');
    const load = rustFn(src, 'Load');
    expect(load).toContain('read_picture(stg)');
    expect(load).toContain('read_size(stg)');
    expect(rustFn(src, 'GetExtent')).toContain('extent(&s.emf).or(s.size)');
  });
});

describe('Word\'s calls reach the drawings on their own thread (coordinators #1435)', () => {
  it('every COM object of the object server is not agile, so COM keeps its calls on the object thread', () => {
    const marks = rust('ole.rs').match(/#\[implement\([^)]*\)\]/g) ?? [];
    expect(marks.length).toBeGreaterThanOrEqual(2);
    for (const m of marks) expect(m, m).toContain('Agile = false');
  });
});
