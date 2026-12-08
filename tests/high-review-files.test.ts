// @vitest-environment jsdom
//
// Outside review, high-severity file bugs (group "files"): attachments named from a shared library
// file, compound files with folders, SD files through a spreadsheet, the Zotero key, and a CDXML
// file saved twice.

import { describe, it, expect, vi, beforeEach } from 'vitest';

// the desktop app's file commands, recorded
const calls = vi.hoisted(() => [] as { cmd: string; path: string }[]);
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: unknown, opts?: { headers: Record<string, string> }) => {
    const a = args as Record<string, string>;
    const path = cmd === 'write_binary_file' ? decodeURIComponent(opts!.headers.path) : a.path;
    calls.push({ cmd, path });
    if (cmd === 'read_binary_file') return new Uint8Array([37, 80, 68, 70]).buffer;
    return undefined;
  },
}));

import { folderPlace, pdfFileName, isAttachmentName } from '../src/library/library-store';
import { cfbStreams, writeCfb } from '../src/io/cfb';
import { chemdrawInObject } from '../src/io/ole-object';
import { readSdf, sdfText, parseSdf } from '../src/io/sheet-files';
import { syncZotero } from '../src/library/online';
import { emptyLibrary } from '../src/library/library';
import { Doc } from '../src/model';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { adoptSaved } from '../src/io/document-file';

beforeEach(() => { calls.length = 0; });

describe('Attach PDF with a reference id from a shared library file', () => {
  const folder = '/home/jdoe/Example Lab Library';
  const pdfs = `${folder}/Chem Illustrator Library PDFs`;
  // ids as a damaged or hostile library file could hold them
  const hostile = ['../../evil', '..\\..\\evil', '/etc/evil', 'C:\\Windows\\evil', 'C:evil', 'a\u0000b', 'NUL', 'con', '.', '..', 'a/../../b', ''];

  it('keeps the PDF inside the library’s PDF folder whatever the id', async () => {
    const place = folderPlace(folder);
    const names = new Set<string>();
    for (const id of hostile) {
      const name = pdfFileName(id);
      expect(isAttachmentName(name), JSON.stringify(id)).toBe(true);
      names.add(name);
      await place.writeFile(name, new Uint8Array([1]));
    }
    // two different ids never share a file
    expect(names.size).toBe(hostile.length);
    expect(pdfFileName('a/b')).not.toBe(pdfFileName('a-b'));
    // an ordinary id keeps its own name (PDFs attached before still open)
    expect(pdfFileName('r-0a1b2c')).toBe('r-0a1b2c.pdf');
    const written = calls.filter((c) => c.cmd === 'write_binary_file').map((c) => c.path);
    expect(written).toHaveLength(hostile.length);
    for (const p of written) {
      expect(p.startsWith(`${pdfs}/`)).toBe(true);
      const rest = p.slice(pdfs.length + 1);
      expect(rest).not.toMatch(/[\\/:\u0000]/);
      expect(rest.startsWith('.')).toBe(false);
    }
  });

  it('never reads or writes a name that leaves the folder', async () => {
    const place = folderPlace(folder);
    for (const bad of ['../evil.pdf', '..\\evil.pdf', '/etc/evil.pdf', 'C:\\evil.pdf', 'C:evil.pdf', 'a\u0000.pdf', 'NUL.pdf', '..']) {
      await expect(place.writeFile(bad, new Uint8Array([1]))).rejects.toThrow(/not a plain file name/);
      expect(await place.readFile(bad)).toBeNull();
      expect(await place.filePath(bad)).toBeNull();
    }
    expect(calls.filter((c) => c.cmd === 'write_binary_file' || c.cmd === 'read_binary_file')).toEqual([]);
    expect(await place.readFile('r-0a1b2c.pdf')).not.toBeNull();
  });

  // A shared library file changed by hand could name a program kept in the PDFs' folder: Open PDF
  // opened whatever file was named in its own program, so it would have started it.
  it('opens only a PDF in its own program', async () => {
    const place = folderPlace(folder);
    for (const bad of ['setup.exe', 'run.bat', 'script.ps1', 'notes.pdf.lnk', 'macro.docm', 'pdf']) expect(await place.filePath(bad), bad).toBeNull();
    expect(await place.filePath('r-0a1b2c.pdf')).toBe(`${pdfs}/r-0a1b2c.pdf`);
    expect(await place.filePath('Paper.PDF')).toBe(`${pdfs}/Paper.PDF`);
  });
});

describe('compound files with folders', () => {
  it('reads the top folder’s WordDocument, not one of an object embedded in a folder of its own', () => {
    const top = new TextEncoder().encode('TOP');
    const inner = new TextEncoder().encode('INNER');
    // a top-level WordDocument, an ObjectPool folder, and in it another WordDocument (as Word keeps an embedded Word document)
    const b = writeCfb([['WordDocument', top], ['ObjectPool', new Uint8Array(0)], ['WordDocumenX', inner]]);
    const dv = new DataView(b.buffer);
    const dir = 512 * (dv.getUint32(0x30, true) + 1);
    const entry = (i: number) => dir + 128 * i;
    const FREE = 0xffffffff;
    const link = (i: number, left: number, right: number, child: number) => {
      dv.setUint32(entry(i) + 68, left, true);
      dv.setUint32(entry(i) + 72, right, true);
      dv.setUint32(entry(i) + 76, child, true);
    };
    // root (0) → WordDocument (1), its sibling ObjectPool (2), a storage holding entry 3
    link(0, FREE, FREE, 1);
    link(1, FREE, 2, FREE);
    link(2, FREE, FREE, 3);
    link(3, FREE, FREE, FREE);
    b[entry(2) + 66] = 1;
    dv.setUint32(entry(2) + 120, 0, true);
    dv.setUint16(entry(3) + 2 * 11, 't'.charCodeAt(0), true); // WordDocumenX → WordDocument
    const streams = cfbStreams(b);
    expect(new TextDecoder().decode(streams.get('WordDocument'))).toBe('TOP');
    expect([...streams.keys()]).toEqual(['WordDocument']);
  });
});

describe('compound files with folders (review)', () => {
  // a compound file whose entry 1 is a folder (storage) holding entry 2
  function withFolder(inner: Uint8Array): Uint8Array {
    const b = writeCfb([['Folder', new Uint8Array(0)], ['Drawing', inner]]);
    const dv = new DataView(b.buffer);
    const entry = (i: number) => 512 * (dv.getUint32(0x30, true) + 1) + 128 * i;
    const FREE = 0xffffffff;
    const link = (i: number, left: number, right: number, child: number) => {
      dv.setUint32(entry(i) + 68, left, true);
      dv.setUint32(entry(i) + 72, right, true);
      dv.setUint32(entry(i) + 76, child, true);
    };
    link(0, FREE, FREE, 1);
    link(1, FREE, FREE, 2);
    link(2, FREE, FREE, FREE);
    b[entry(1) + 66] = 1;
    dv.setUint32(entry(1) + 120, 0, true);
    return b;
  }
  // the first bytes of a CDX file ("VjCD0100", ChemDraw's published CDX format description)
  const cdx = new Uint8Array([0x56, 0x6a, 0x43, 0x44, 0x30, 0x31, 0x30, 0x30, 4, 3, 2, 1, 0, 0, 0, 0]);

  it('finds a ChemDraw drawing kept in a folder of the object', () => {
    expect(chemdrawInObject(withFolder(cdx), 'ChemDraw.Document.6.0')).toEqual(cdx);
  });

  it('reads every stream by name from a file whose folder tree is damaged', () => {
    const b = withFolder(new TextEncoder().encode('DATA'));
    const dv = new DataView(b.buffer);
    // the root's child points nowhere
    dv.setUint32(512 * (dv.getUint32(0x30, true) + 1) + 76, 0xffffffff, true);
    expect(new TextDecoder().decode(cfbStreams(b).get('Drawing'))).toBe('DATA');
  });
});

// methane, CH4 (PubChem CID 297: molecular weight 16.04 g/mol), hand-written to the V2000 layout
const METHANE = `methane\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
M  END`;
// a record with no atoms (data only), as SD files list a reagent with no structure
const EMPTY = `blank\n  test\n\n  0  0  0  0  0  0  0  0  0  0999 V2000\nM  END`;

describe('SD files through a spreadsheet', () => {
  it('keeps the header and a first record with no structure', () => {
    const text = `${EMPTY}\n> <ID>\nCPD-1\n\n> <MW>\n0\n\n$$$$\n${METHANE}\n> <ID>\nCPD-2\n\n> <MW>\n16.04\n\n$$$$\n`;
    const { book } = readSdf(text, 'Compounds');
    const back = parseSdf(sdfText(book.sheet, book.drawingStyle));
    expect(back.map((r) => r.title)).toEqual(['blank', 'methane']);
    expect(back.map((r) => r.data)).toEqual([[['ID', 'CPD-1'], ['MW', '0']], [['ID', 'CPD-2'], ['MW', '16.04']]]);
  });

  it('finds the header by its Structure cell: with panes unfrozen, under a title row, or with no structure drawn', () => {
    const text = `${EMPTY}\n> <ID>\nCPD-1\n\n$$$$\n${METHANE}\n> <ID>\nCPD-2\n\n$$$$\n`;
    // View > Freeze Panes > Unfreeze Panes: the first record (no atoms) is still a record
    const { book } = readSdf(text, 'Compounds');
    book.sheet.setFrozen(0, 0);
    let back = parseSdf(sdfText(book.sheet, book.drawingStyle));
    expect(back.map((r) => r.data)).toEqual([[['ID', 'CPD-1']], [['ID', 'CPD-2']]]);
    // a title row typed above the header (panes unfrozen) is neither the header nor a record
    book.sheet.insertRows(0, 1);
    book.sheet.setInput(0, 1, 'Example Lab compounds');
    book.sheet.setFrozen(0, 0);
    back = parseSdf(sdfText(book.sheet, book.drawingStyle));
    expect(back.map((r) => r.data)).toEqual([[['ID', 'CPD-1']], [['ID', 'CPD-2']]]);
    // records with no atoms only: saved, not refused
    const only = readSdf(`${EMPTY}\n> <ID>\nCPD-1\n\n$$$$\n`, 'Compounds').book;
    expect(parseSdf(sdfText(only.sheet, only.drawingStyle)).map((r) => r.data)).toEqual([[['ID', 'CPD-1']]]);
  });

  it('keeps each data item exactly as written, not as the sheet would read it typed', () => {
    const items: [string, string][] = [['Formula', '=1+2'], ['Purity', '1.50'], ['Code', '00123'], ['Ratio', '1.23456789012345'], ['Date', '1/2'], ['Flag', 'TRUE'], ['Note', "'quoted"], ['Yield', '85%'], ['Grouped', '1,234'], ['MW', '16.04']];
    const text = `${METHANE}\n${items.map(([k, v]) => `> <${k}>\n${v}\n`).join('\n')}\n$$$$\n`;
    const { book } = readSdf(text, 'Compounds');
    const s = book.sheet;
    book.recalc();
    // shown as written (the formula-looking item is text, not 3)
    expect(s.shownText(1, 2)).toBe('=1+2');
    // a number written plainly stays a number, for sorting and formulas
    expect(s.values.get(1 * 16384 + 11)).toBe(16.04);
    expect(s.values.get(1 * 16384 + 9)).toBeCloseTo(0.85, 10);
    // however it is written (1.50 with its trailing zero too), and the code with leading zeros is text
    expect(s.values.get(1 * 16384 + 3)).toBe(1.5);
    expect(s.values.get(1 * 16384 + 4)).toBe('00123');
    const back = parseSdf(sdfText(s, book.drawingStyle));
    expect(back[0].data).toEqual(items);
  });

  it('keeps numbers written in any form as numbers, and writes each back as written', () => {
    // molar mass of glucose, C6H12O6: 180.16 g/mol (PubChem CID 5793), written with a trailing zero
    const items: [string, string][] = [['MW', '180.160'], ['Purity', '7.50'], ['Conc', '1e-5'], ['Eq', '1.0'], ['Part', '.5'], ['Shift', '+3']];
    const text = `${METHANE}\n${items.map(([k, v]) => `> <${k}>\n${v}\n`).join('\n')}\n$$$$\n`;
    const { book } = readSdf(text, 'Compounds');
    const s = book.sheet;
    book.recalc();
    expect(items.map((_, i) => s.values.get(1 * 16384 + 2 + i))).toEqual([180.16, 7.5, 1e-5, 1, 0.5, 3]);
    const back = parseSdf(sdfText(s, book.drawingStyle));
    expect(back[0].data).toEqual(items);
    // a value changed is written as the sheet shows it
    s.setInput(1, 3, '7.6');
    book.recalc();
    expect(parseSdf(sdfText(s, book.drawingStyle))[0].data[1]).toEqual(['Purity', '7.6']);
  });
});

describe('Zotero’s API key', () => {
  it('goes in a header, never in the address, and never into a message', async () => {
    const key = 'Ab12Cd34Ef56Gh78Ij90Kl12';
    const seen: { url: string; headers?: Record<string, string> }[] = [];
    await syncZotero(emptyLibrary(), { library: 'users/1', key, version: 0 }, async (url, headers) => { seen.push({ url, headers }); return '[]'; });
    expect(seen.length).toBeGreaterThan(0);
    for (const s of seen) {
      expect(s.url).not.toContain(key);
      expect(s.url).not.toMatch(/[?&]key=/);
      expect(s.headers).toEqual({ 'Zotero-API-Key': key });
    }
    // an error that names the address it read (as a network library's might) doesn't show the key
    const failing = async (url: string) => { throw new Error(`Could not read ${url}&key=${key}: connection reset`); };
    const err = await syncZotero(emptyLibrary(), { library: 'users/1', key, version: 0 }, failing).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/Could not reach Zotero/);
    expect((err as Error).message).not.toContain(key);
  });
});

describe('a CDXML file saved twice', () => {
  it('writes a document style and background changed after the first save', () => {
    const doc = new Doc();
    doc.bulk(() => { const a = doc.addAtom(100, 100), b = doc.addAtom(114.4, 100); doc.addBond(a.id, b.id); });
    const first = writeCdxml(doc, { name: 'a.cdxml' });
    adoptSaved(doc, first);
    expect(writeCdxml(doc, { name: 'a.cdxml' })).toBe(first);
    doc.style = { ...doc.style, bondLength: 20 };
    doc.background = '#ffff00';
    const second = writeCdxml(doc, { name: 'a.cdxml' });
    const back = readCdxml(second).doc;
    expect(back.style.bondLength).toBeCloseTo(20, 2);
    expect(back.background.toLowerCase()).toBe('#ffff00');
  });
});

describe('SD titles and field names opened in a sheet', () => {
  it('keeps titles and field names as the text they are, and saves 00123 back as 00123', () => {
    const rec = `00123\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
M  END`;
    const fields: [string, string][] = [['2024', 'a'], ['1/2', 'b'], ['=A1', 'c'], ['TRUE', 'd']];
    const text = `${rec}\n${fields.map(([k, v]) => `> <${k}>\n${v}\n`).join('\n')}\n$$$$\n`;
    const { book } = readSdf(text, 'Compounds');
    const s = book.sheet;
    book.recalc();
    expect([0, 1, 2, 3, 4, 5].map((c) => s.values.get(c))).toEqual(['Structure', 'Name', '2024', '1/2', '=A1', 'TRUE']);
    expect(s.values.get(1 * 16384 + 1)).toBe('00123');
    const back = parseSdf(sdfText(s, book.drawingStyle));
    expect(back[0].title).toBe('00123');
    expect(back[0].data).toEqual(fields);
  });
});
