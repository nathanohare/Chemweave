// @vitest-environment jsdom
// Word, RTF and ODT lows (batch #842): Word Count of a selection with a table in it, a copied
// numbered list's first number, an RTF file whose last paragraph has no \par, \ucN inside text
// that isn't read, the SI Word snapshot of two projects with one title in one folder and of one
// saved in Word while it was being made, and a password-protected or damaged Word or PowerPoint
// macro file or template opening as what its name says.
import { describe, it, expect, vi, beforeAll } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no disk here'); } }));

import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { countDocument, countedDocText } from '../src/document/word-count';
import { newDocument, type DocText } from '../src/document/document';
import { richToHtml, htmlToRich } from '../src/text/html';
import { listInfo, numberedAsShown } from '../src/text/paragraphs';
import { readDocumentFile } from '../src/io/doc-files';
import { SEARCHED_EXTENSIONS } from '../src/library/structures';
import { readRtf } from '../src/io/rtf';
import { writeCfb } from '../src/io/cfb';
import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { JournalFolder } from '../src/si/journal';
import { molFacts } from '../src/si/chem';
import { readScene, sceneToDoc } from '../src/io/chem-formats';
import { writeDocx, type DocxDeps } from '../src/io/docx-write';
import { ACS_1996 } from '../src/style';
import { savedHere, setSnapshotFolder, snapshotDocxName, snapshotNameOf, writeSnapshotDocx } from '../src/si/snapshot-docx';

const OBJ = '\uFFFC';

describe('Word Count of a selection', () => {
  // a paragraph, a table of two cells, a paragraph
  const t = {
    ...newDocument(),
    runs: [{ text: 'one two\n' }, { text: OBJ, obj: 1 }, { text: '\nthree' }],
    objects: { 1: { kind: 'table', table: { rows: [[{ runs: [{ text: 'alpha beta' }] }, { runs: [{ text: 'gamma' }] }]] } } },
  } as unknown as DocText;
  it('counts the words in a table it takes in, as the whole document does', () => {
    expect(countDocument(t, false).words).toBe(6);
    // (Select All: the whole text selected)
    expect(countDocument(t, false, [0, 15]).words).toBe(6);
    // (a selection that stops before the table leaves it out)
    expect(countDocument(t, false, [0, 7]).words).toBe(2);
  });
  it('counts a table inside a text box with the text boxes', () => {
    const tb = {
      ...newDocument(),
      runs: [{ text: 'one ' }, { text: OBJ, obj: 2 }],
      objects: {
        1: { kind: 'table', table: { rows: [[{ runs: [{ text: 'alpha beta gamma' }] }]] } },
        2: { kind: 'textbox', runs: [{ text: 'boxed ' }, { text: OBJ, obj: 1 }] },
      },
    } as unknown as DocText;
    expect(countDocument(tb, true).words).toBe(5);
    expect(countDocument(tb, false).words).toBe(1);
  });
  it('gives the status bar the same text, tables included', () => {
    expect(countedDocText(t).split(/\s+/).filter(Boolean)).toEqual(['one', 'two', 'alpha', 'beta', 'gamma', 'three']);
  });
});

describe('a numbered list copied for other programs', () => {
  it('keeps a start above 1 as the HTML list\'s start, and reads it back', () => {
    const text = { runs: [{ text: 'third\nfourth', size: 10 }], paras: [{ list: 'number' as const, startAt: 3 }, { list: 'number' as const, startAt: 3 }] };
    const html = richToHtml(text);
    expect(html).toMatch(/<ol[^>]* start="3"/);
    // (pasted from another program: only the HTML list, not this program's own copy)
    const foreign = '<ol start="3"><li>third</li><li>fourth</li></ol>';
    const got = htmlToRich(foreign);
    expect(got?.paras[0]).toMatchObject({ list: 'number', startAt: 3 });
    expect(got?.paras[1].startAt).toBeUndefined();
  });
  it('writes an item that starts the numbering again with its own number, and reads it back', () => {
    const paras = [{ list: 'number' as const, startAt: 2 }, { list: 'number' as const, startAt: 2 }, { list: 'number' as const, startAt: 1 }, { list: 'number' as const, startAt: 1 }];
    const html = richToHtml({ runs: [{ text: 'b\nc\na\nb', size: 10 }], paras });
    expect(html).toMatch(/<ol[^>]* start="2"/);
    expect(html).toContain('<li value="1">');
    const back = htmlToRich(html.replace(/ data-[a-z-]+="[^"]*"/, ''));
    expect(listInfo(back!.paras).map((x) => x.n)).toEqual([2, 3, 1, 2]);
  });
  it('reads a start on a list whose items hold paragraphs, and a Word list\'s first number', () => {
    const got = htmlToRich('<ol start="4"><li><p>d</p></li><li><p>e</p></li></ol>');
    expect(got?.paras).toEqual([{ list: 'number', startAt: 4 }, { list: 'number' }]);
    // (Word's own HTML: paragraphs with mso-list, the number in front)
    const item = (n: string, t: string) => `<p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>${n}.<span>&nbsp; </span></span><![endif]>${t}</p>`;
    const word = htmlToRich(`${item('3', 'c')}${item('4', 'd')}<p>between</p>${item('1', 'a')}`);
    expect(listInfo(word!.paras).map((x) => x.n)).toEqual([3, 4, undefined, 1]);
  });
  it('reads start as a browser does: digits only', () => {
    for (const [v, want] of [['0x10', 0], ['1e3', 1], ['5abc', 5], ['', undefined], ['-2', undefined], ['99999', undefined]] as const) {
      const got = htmlToRich(`<ol start="${v}"><li>x</li><li>y</li></ol>`);
      expect(got?.paras[0].startAt === undefined ? undefined : got?.paras[0].startAt, v).toBe(want === 1 ? undefined : want);
    }
  });
  it('numbers a list copied from partway down as it is shown, for other programs only', () => {
    const all = [{ list: 'number' as const }, { list: 'number' as const }, { list: 'number' as const }, { list: 'number' as const }];
    const sel = all.slice(2);
    const shown = numberedAsShown(all, 2, sel);
    expect(listInfo(shown).map((x) => x.n)).toEqual([3, 4]);
    // (Chemweave's own copy keeps them as they are: pasted after item 4, they follow on as 5 and 6)
    const html = richToHtml({ runs: [{ text: 'c\nd', size: 10 }], paras: shown }, { ownParas: sel });
    expect(html).toMatch(/<ol[^>]* start="3"/);
    const own = htmlToRich(html);
    expect(own?.paras).toEqual(sel);
    expect(listInfo([...all, ...own!.paras]).map((x) => x.n)).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it('writes no start for a list from 1', () => {
    expect(richToHtml({ runs: [{ text: 'a\nb', size: 10 }], paras: [{ list: 'number' }, { list: 'number' }] })).not.toContain(' start=');
  });
});

const rtf = (s: string) => readRtf(new TextEncoder().encode(s)).doc;

describe('RTF', () => {
  it('keeps the settings of a last paragraph the file ends without \\par', () => {
    expect(rtf('{\\rtf1\\ansi\\qc\\b Hello}').paras).toEqual([{ align: 'center' }]);
    expect(rtf('{\\rtf1\\ansi\\qc Hello\\par\\qr World}').paras).toEqual([{ align: 'center' }, { align: 'right' }]);
  });
  it('reads a \\u in a bookmark\'s name as its character', () => {
    const t = rtf('{\\rtf1\\ansi {\\*\\bkmkstart n\\u946?x}A\\par}');
    expect(t.paras[0].marks).toEqual(['n\u03b2x']);
  });
  it('takes \\ucN in text that isn\'t read, so what stands in for a \\u is skipped by the right count', () => {
    // (RTF 1.9.1, \ucN: \uc0 says nothing stands in, so \bin1 is read and skips the "{"; with \uc1
    // still in force, \bin1 would be taken as the stand-in and the "{" would open a group, hiding B)
    const runs = rtf('{\\rtf1\\ansi A{\\*\\foo\\uc0\\u8212\\bin1 {}B\\par}').runs;
    expect(runs.map((r) => r.text).join('')).toBe('AB');
  });
});

describe('opening a Word or PowerPoint macro file or template', () => {
  function workspace(real = false) {
    const read = vi.fn(real ? readDocumentFile : async () => { throw new Error('This file is protected with a password.'); });
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (s: string, n: number) => s.length * n * 0.5,
      sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
      documents: { read, write: async () => new Uint8Array() },
    };
    return { ws: new Workspace(new Doc(), hooks), read };
  }
  // a file with a password to open: a compound file holding EncryptionInfo and EncryptedPackage ([MS-OFFCRYPTO] 2.3.4.4)
  const ole = writeCfb([['EncryptionInfo', new Uint8Array(8)], ['EncryptedPackage', new Uint8Array(16)]]);
  const damagedZip = zipSync({ 'nothing.xml': strToU8('<x/>') });
  const said: string[] = [];
  window.alert = (m?: unknown) => { said.push(String(m)); };
  it.each(['Report.docm', 'Letter.dotx', 'Macro.dotm'])('reads %s as a Word document, with a password or damaged', async (name) => {
    for (const bytes of [ole, damagedZip]) {
      const { ws, read } = workspace();
      said.length = 0;
      expect(await ws.openBytes(bytes, name)).toBe(false);
      expect(read).toHaveBeenCalledTimes(1);
      expect(said.join(' ')).toMatch(/password/);
    }
  });
  it('reads a damaged macro file or template with the Word reader, which says it is damaged', async () => {
    for (const name of ['Report.docm', 'Letter.dotx']) {
      const { ws, read } = workspace(true);
      said.length = 0;
      expect(await ws.openBytes(damagedZip, name)).toBe(false);
      expect(read).toHaveBeenCalledTimes(1);
      expect(said.join(' ')).not.toMatch(/CDXML|slide/i);
    }
  });
  it('says a file has a password whatever it is named', async () => {
    const { ws, read } = workspace();
    said.length = 0;
    expect(await ws.openBytes(ole, 'Backup.bak')).toBe(false);
    expect(read).not.toHaveBeenCalled();
    expect(said.join(' ')).toMatch(/password/);
  });
  it('searches Word and PowerPoint macro files and templates in Find in Files', () => {
    for (const x of ['docm', 'dotx', 'dotm', 'pptm', 'potx', 'potm', 'ppsx', 'ppsm']) expect(SEARCHED_EXTENSIONS).toContain(x);
    expect(SEARCHED_EXTENSIONS).not.toContain('doc');
  });
  it.each(['Talk.pptm', 'Theme.potx', 'Show.ppsx'])('reads %s as a presentation, not a drawing', async (name) => {
    const { ws, read } = workspace();
    said.length = 0;
    expect(await ws.openBytes(ole, name)).toBe(false);
    expect(read).not.toHaveBeenCalled();
    expect(said.join(' ')).toMatch(/password/);
    expect(said.join(' ')).not.toMatch(/CDXML/i);
  });
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });

const FIXTURE = join(__dirname, 'fixtures', 'si-example');
function exampleFolder(): MemoryFolder {
  const f = new MemoryFolder('Example project');
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name !== 'README.md') f.files.set(relative(FIXTURE, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(FIXTURE);
  return f;
}
const TITLE = JSON.parse(readFileSync(join(FIXTURE, 'project.json'), 'utf8')).title as string;
const deps: DocxDeps = { picture: async () => ({ png: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), w: 72, h: 36 }) };
const compileHost = () => ({
  contentsOf: (mol: string) => { const s = readScene('mol', mol); return s ? sceneToDoc(s, ACS_1996).doc.contents() : null; },
  sizeOf: () => null,
  facts: async (mols: (string | null)[]) => mols.map((m) => (m ? molFacts(RDKit, m) : null)),
});

describe('the SI Word snapshot', () => {
  it('beside a project file, is named after the file, so two projects with one title in one folder keep their own', async () => {
    const p = await SiProject.open(new JournalFolder(exampleFolder()));
    expect(snapshotNameOf(p)).toBe(snapshotDocxName(TITLE));
    const beside = new MemoryFolder('Projects');
    p.file = '/home/jdoe/Projects/Reduction B.chemsi';
    setSnapshotFolder(p, beside);
    expect(snapshotNameOf(p)).toBe('Reduction B (Snapshot).docx');
    p.file = 'C:\\Users\\jdoe\\Reduction A.CHEMSI';
    // (an extension that is not exactly ".chemsi" gets the name mark, so Run.chemsi and Run.CHEMSI differ)
    expect(snapshotNameOf(p)).toMatch(/^Reduction A [0-9a-z]{6} \(Snapshot\)\.docx$/);
    // (names alike once cut at 80 characters, or once cleaned, still differ)
    const long = 'A long project file name about the reduction of acetophenone with sodium borohydride, batch';
    const names = ['/p/' + long + ' 1.chemsi', '/p/' + long + ' 2.chemsi', '/p/A  B.chemsi', '/p/A B.chemsi', '/p/A?B.chemsi', '/p/A_B.chemsi'].map((f) => { p.file = f; return snapshotNameOf(p); });
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n.endsWith(' (Snapshot).docx')).toBe(true);
    setSnapshotFolder(p, null);
    expect(snapshotNameOf(p)).toBe(snapshotDocxName(TITLE));
  });
  it('is not written over a copy saved in Word while it was being made', async () => {
    const f = exampleFolder();
    const p = await SiProject.open(new JournalFolder(f));
    const name = snapshotDocxName(TITLE);
    const word = zipSync({ '[Content_Types].xml': strToU8('<Types/>'), 'docProps/app.xml': strToU8('<Properties><Application>Microsoft Office Word</Application></Properties>') });
    const got = await writeSnapshotDocx(p, {
      compileHost,
      // (Word saves the file while the snapshot is being compiled)
      docx: async (doc) => { f.files.set(name, word); return writeDocx({ ...doc, drawingStyle: { ...ACS_1996 } }, deps, 'SI'); },
    });
    expect(got).toBe('theirs');
    expect(f.files.get(name)).toBe(word);
    expect(savedHere(word)).toBe(false);
  }, 60000);
});
