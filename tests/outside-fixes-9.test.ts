// @vitest-environment jsdom
//
// Outside-review fixes, round 9: one describe block for each item taken. Every file here is built in the test itself
// (simulated, not made by Word, Excel, PowerPoint or any other program). The markup follows ECMA-376 Part 1 (17.3.3.29
// txbxContent, 17.9 numbering), the RTF 1.9.1 specification (Tables: \intbl, \cell, \trowd; \sect, \page), HTML (BR and
// block elements) and [MS-DOC] / ODF only where a test says so.

import { describe, it, expect, vi } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf } from '../src/io/rtf';
import { htmlToRich } from '../src/text/html';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { JournalFolder } from '../src/si/journal';
import { molFacts } from '../src/si/chem';
import { readScene, sceneToDoc } from '../src/io/chem-formats';
import { ACS_1996 } from '../src/style';
import { setSnapshotFolder, snapshotNameOf, writeSnapshotDocx, snapshotSource, SnapshotKeeper } from '../src/si/snapshot-docx';
import { newDocument, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import type { ParaStyle, TextRun, TableData } from '../src/model';

vi.mock('../src/links', async (orig) => {
  const m = await orig<typeof import('../src/links')>();
  return { ...m, officeTarget: vi.fn(m.officeTarget) };
});
import * as links from '../src/links';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const deps: DocxDeps = { async picture() { return null as never; }, async svgToPng() { return PNG; } };

/** A document of plain paragraphs, each with the paragraph settings given. */
function docOf(paras: { text: string; ps?: Partial<ParaStyle> }[]): DocText {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  const runs: TextRun[] = paras.map((p, i) => ({ ...N, text: p.text + (i < paras.length - 1 ? '\n' : '') }));
  return { ...d, runs, paras: paras.map((p) => paraFromStyle(d.styles.Normal, p.ps ?? {})) };
}
/** A drawn table (one of this program's, in a Word file) with the extras given, as a document. */
const tableDoc = (extra: Partial<TableData>): DocText => {
  const d = docOf([{ text: '￼' }]);
  const table: TableData = { cols: [100, 100], rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]], head: 0, lines: 'grid', ...extra } as never;
  return { ...d, runs: [{ ...d.runs[0], obj: 1, text: '￼' }], objects: { 1: { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 200, y2: 40, table }] } } as never } };
};
const tableOf = (doc: DocText): TableData | undefined => {
  const shape = Object.values(doc.objects).find((o) => o.kind === 'drawing') as { contents: { shapes: { table?: TableData }[] } } | undefined;
  return shape?.contents.shapes[0].table;
};

describe('Document ▸ a link in a drawn table title is compared once, not once for each character', () => {
  it('works out a run\'s link once', async () => {
    const link = 'https://example.org/' + 'a'.repeat(200);
    const bytes = await writeDocx(tableDoc({ title: [{ text: 'T'.repeat(300), link }] }), deps);
    const spy = vi.mocked(links.officeTarget);
    spy.mockClear();
    const back = await readDocx(bytes);
    expect(tableOf(back.doc)?.title?.[0].link).toBe(link);
    // (one run, one link: a few calls at most, where it was one for each of the 300 characters)
    expect(spy.mock.calls.length).toBeLessThan(20);
  });
});

describe('Document ▸ a drawn table saved with a link that is not text opens', () => {
  it('reads it with no link', async () => {
    const link = 'https://example.org/x';
    const files = unzipSync(await writeDocx(tableDoc({ title: [{ text: 'Title', link }] }), deps));
    const name = Object.keys(files).find((n) => /^customXml\/item\d+\.xml$/.test(n))!;
    const xml = strFromU8(files[name]);
    const stored = `&quot;link&quot;:&quot;${link}&quot;`;
    expect(xml).toContain(stored);
    files[name] = strToU8(xml.replace(stored, '&quot;link&quot;:null'));
    const back = await readDocx(zipSync(files));
    expect(tableOf(back.doc)?.title?.map((r) => r.text).join('')).toBe('Title');
  });
});

describe('Document ▸ a link edited in Word in the notes of a drawn table is kept when a line of the notes holds a Word text box', () => {
  const NS_DRAW = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
  const box = `<w:r><w:drawing ${NS_DRAW}><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="1828800" cy="457200"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="1" name="Text Box 1"/><wp:cNvGraphicFramePr/>`
    + '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1828800" cy="457200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr>'
    + '<wps:txbx><w:txbxContent><w:p><w:r><w:t>Box</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
  it('reads the new address, and the notes are not put in the body again', async () => {
    const files = unzipSync(await writeDocx(tableDoc({ notes: [{ text: 'First line\nSecond ' }, { text: 'link', link: 'https://example.org/old' }] }), deps));
    const doc = strFromU8(files['word/document.xml']);
    const rels = strFromU8(files['word/_rels/document.xml.rels']);
    expect(doc).toContain('First line</w:t></w:r>');
    files['word/document.xml'] = strToU8(doc.replace('First line</w:t></w:r>', `First line</w:t></w:r>${box}`));
    files['word/_rels/document.xml.rels'] = strToU8(rels.replace('https://example.org/old', 'https://example.org/new'));
    const back = (await readDocx(zipSync(files))).doc;
    expect(tableOf(back)?.notes?.filter((r) => r.link).map((r) => r.link)).toEqual(['https://example.org/new']);
    // (the notes are in the table: the body has the table's paragraph and no more lines of them)
    expect(back.runs.map((r) => r.text).join('').split('First line').length).toBe(1);
  });
  it('keeps the text box in the document, after the table', async () => {
    const files = unzipSync(await writeDocx(tableDoc({ notes: [{ text: 'First line' }] }), deps));
    const doc = strFromU8(files['word/document.xml']);
    files['word/document.xml'] = strToU8(doc.replace('First line</w:t></w:r>', `First line</w:t></w:r>${box}`));
    const back = (await readDocx(zipSync(files))).doc;
    const boxes = back.runs.filter((r) => r.obj !== undefined && back.objects[r.obj]?.kind === 'textbox');
    expect(boxes.length).toBe(1);
    const o = back.objects[boxes[0].obj!] as Extract<typeof back.objects[number], { kind: 'textbox' }>;
    expect(o.runs.map((r) => r.text).join('')).toBe('Box');
    expect(back.runs.map((r) => r.text).join('').split('First line').length).toBe(1);
  });
  it('keeps a text box in a line of the title too', async () => {
    const files = unzipSync(await writeDocx(tableDoc({ title: [{ text: 'Table 1. Results' }] }), deps));
    const doc = strFromU8(files['word/document.xml']);
    expect(doc).toContain('Table 1. Results</w:t></w:r>');
    files['word/document.xml'] = strToU8(doc.replace('Table 1. Results</w:t></w:r>', `Table 1. Results</w:t></w:r>${box}`));
    const back = (await readDocx(zipSync(files))).doc;
    expect(tableOf(back)?.title?.map((r) => r.text).join('')).toBe('Table 1. Results');
    expect(back.runs.some((r) => r.obj !== undefined && back.objects[r.obj]?.kind === 'textbox')).toBe(true);
    expect(back.runs.map((r) => r.text).join('').split('Table 1. Results').length).toBe(1);
  });
});

describe('Document ▸ a drawn table saved with damaged title or notes runs opens', () => {
  it('leaves out a run that has no text and a note whose text is not text', async () => {
    const files = unzipSync(await writeDocx(tableDoc({ title: [{ text: 'Title' }], notes: [{ text: 'Note' }] }), deps));
    const name = Object.keys(files).find((n) => /^customXml\/item\d+\.xml$/.test(n))!;
    const xml = strFromU8(files[name]);
    const t = '&quot;title&quot;:[{&quot;text&quot;:&quot;Title&quot;}]';
    const n = '&quot;notes&quot;:[{&quot;text&quot;:&quot;Note&quot;}]';
    expect(xml).toContain(t);
    expect(xml).toContain(n);
    files[name] = strToU8(xml.replace(t, '&quot;title&quot;:[null,{&quot;text&quot;:&quot;Title&quot;}]').replace(n, '&quot;notes&quot;:[{&quot;text&quot;:7},{&quot;text&quot;:&quot;Note&quot;}]'));
    const back = await readDocx(zipSync(files));
    expect(tableOf(back.doc)?.title?.map((r) => r.text).join('')).toBe('Title');
    expect(tableOf(back.doc)?.notes?.map((r) => r.text).join('')).toBe('Note');
  });
});

describe('RTF reader ▸ a section or page break in the first cell of cells written before their row stays in the cell', () => {
  const read = (rtf: string) => readRtf(strToU8(rtf)).doc;
  const cells = (d: DocText) => {
    const t = Object.values(d.objects).find((o) => o.kind === 'table') as { table: TableData } | undefined;
    return t?.table.rows.map((r) => r.map((c) => c.runs.map((x) => x.text).join('').replace(/\n/g, '|')));
  };
  it('\\sect in the first cell', () => {
    const d = read('{\\rtf1\\pard\\intbl A\\sect B\\cell C\\cell\\trowd\\cellx2000\\cellx4000\\row}');
    expect(cells(d)).toEqual([['A|B', 'C']]);
    expect(d.paras.some((p) => !!p.section)).toBe(false);
  });
  it('\\page in the first cell', () => {
    const d = read('{\\rtf1\\pard\\intbl A\\page B\\cell C\\cell\\trowd\\cellx2000\\cellx4000\\row}');
    expect(cells(d)).toEqual([['A|B', 'C']]);
  });
  it('a stray \\intbl paragraph still lets the section break through', () => {
    const d = read('{\\rtf1\\pard\\intbl One\\sect\\pard Two\\par}');
    expect(d.paras.some((p) => !!p.section)).toBe(true);
  });
  it('a first cell of any length, with no limit on how far its cell end is', () => {
    const d = read(`{\\rtf1\\pard\\intbl A\\sect ${'x'.repeat(2100)}\\cell C\\cell\\trowd\\cellx2000\\cellx4000\\row}`);
    expect(cells(d)).toEqual([[`A|${'x'.repeat(2100)}`, 'C']]);
    expect(d.paras.some((p) => !!p.section)).toBe(false);
  });
  it('a first cell of two paragraphs', () => {
    const d = read('{\\rtf1\\pard\\intbl A\\sect B\\par\\pard\\intbl B2\\cell C\\cell\\trowd\\cellx2000\\cellx4000\\row}');
    expect(cells(d)).toEqual([['A|B|B2', 'C']]);
    expect(d.paras.some((p) => !!p.section)).toBe(false);
  });
  it('a break in a paragraph that is not a cell is kept when a real table comes after it', () => {
    const sect = read('{\\rtf1\\pard\\intbl One\\sect Two\\par\\trowd\\cellx2000\\cellx4000\\intbl A\\cell B\\cell\\row}');
    expect(sect.paras.some((p) => !!p.section)).toBe(true);
    const page = read('{\\rtf1\\pard\\intbl One\\page Two\\par\\trowd\\cellx2000\\cellx4000\\intbl A\\cell B\\cell\\row}');
    expect(page.paras.some((p) => !!p.pageBreak)).toBe(true);
    const plain = read('{\\rtf1\\pard\\intbl One\\sect Two\\par\\pard Three\\par\\trowd\\cellx2000\\cellx4000\\intbl A\\cell B\\cell\\row}');
    expect(plain.paras.some((p) => !!p.section)).toBe(true);
  });
});

describe('Paste ▸ text nested past the depth limit keeps its words together and its real breaks', () => {
  const deep = (inner: string, n = 260) => `<div>${'<span>'.repeat(n)}${inner}${'</span>'.repeat(n)}</div>`;
  const paras = (html: string) => htmlToRich(html)!.runs.map((r) => r.text).join('').split('\n');
  it('a new line in the source of a text is a space', () => {
    expect(paras(deep('Sodium\nchloride'))).toEqual(['Sodium chloride']);
  });
  it('a <br> at the start of a deep span still breaks the line', () => {
    expect(paras('<div>One' + '<span>'.repeat(260) + '<br>Two' + '</span>'.repeat(260) + '</div>')).toEqual(['One', 'Two']);
  });
  it('a <br> at the end of a deep node still breaks before the text after it', () => {
    expect(paras(`<div>One${'<div>'.repeat(260)}Two<br>${'</div>'.repeat(260)}Three</div>`)).toEqual(['One', 'Two', 'Three']);
  });
  it('a <pre> inside the deep nesting keeps its new lines', () => {
    expect(paras(`<div>${'<span>'.repeat(260)}<pre>Line one\nLine two</pre>${'</span>'.repeat(260)}</div>`)).toEqual(['Line one', 'Line two']);
  });
  it('text styled white-space:pre inside the deep nesting keeps its new lines', () => {
    expect(paras(`<div>${'<span>'.repeat(260)}<span style="white-space:pre">Line one\nLine two</span>${'</span>'.repeat(260)}</div>`)).toEqual(['Line one', 'Line two']);
  });
  it('a <br> between two deep spans breaks the line', () => {
    expect(paras(`<div>${'<span>'.repeat(260)}One<br>Two${'</span>'.repeat(260)}</div>`)).toEqual(['One', 'Two']);
  });
});

// ---------------------------------------------------------------- SI snapshots

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
const rdkit = async () => { RDKit ??= await createRequire(import.meta.url)('@rdkit/rdkit')(); };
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
const compileHost = () => ({
  contentsOf: (mol: string) => { const sc = readScene('mol', mol); return sc ? sceneToDoc(sc, ACS_1996).doc.contents() : null; },
  sizeOf: () => null,
  facts: async (mols: (string | null)[]) => mols.map((m) => (m ? molFacts(RDKit, m) : null)),
});
const snapHost = () => ({ compileHost, docx: (doc: DocText) => writeDocx({ ...doc, drawingStyle: { ...ACS_1996 } } as never, deps, 'SI') });
const open = async (file: string, beside: MemoryFolder) => {
  const p = await SiProject.open(new JournalFolder(exampleFolder()));
  p.file = file;
  setSnapshotFolder(p, beside);
  return p;
};

describe('SI Project ▸ Save Word Snapshot with nothing changed does not report another project\'s snapshot as its own', () => {
  it('says it was not replaced, and that it is another project\'s', async () => {
    await rdkit();
    const beside = new MemoryFolder('Projects');
    const a = await open('/home/jdoe/Projects/Run.CHEMSI', beside);
    const name = snapshotNameOf(a);
    const b = await open(`/home/jdoe/Projects/${name.replace(' (Snapshot).docx', '')}.chemsi`, beside);
    expect(snapshotNameOf(b)).toBe(name);
    const flashes: string[] = [];
    const keeper = new SnapshotKeeper({ ...snapHost(), saved: async () => {}, flash: (m: string) => { flashes.push(m); } });
    expect(await keeper.saveNow(b)).toBe('written');
    // (the other project's snapshot takes the name, as it would from a second computer or after a rename)
    const elsewhere = new MemoryFolder('Elsewhere');
    setSnapshotFolder(a, elsewhere);
    await writeSnapshotDocx(a, snapHost());
    beside.files.set(name, elsewhere.files.get(name)!);
    flashes.length = 0;
    expect(await keeper.saveNow(b)).toBe('theirs');
    expect(flashes.join(' ')).toContain('another project file');
    expect(flashes.join(' ')).not.toContain('another program');
    // (the way out is to rename one of the project files, not to move the snapshot)
    expect(flashes.join(' ')).toContain('Rename one of the two project files');
    expect(flashes.join(' ')).not.toContain('or move');
  }, 60_000);
});

describe('SI Project ▸ a backslash in a project file\'s name is part of the name, not a folder separator, off Windows', () => {
  it('gives two such files in one folder their own snapshot names and owners', async () => {
    await rdkit();
    const beside = new MemoryFolder('Projects');
    const a = await open('/home/jdoe/Projects/A\\Run.chemsi', beside);
    const b = await open('/home/jdoe/Projects/B\\Run.chemsi', beside);
    expect(snapshotNameOf(a)).not.toBe(snapshotNameOf(b));
    await writeSnapshotDocx(a, snapHost());
    expect(snapshotSource(beside.files.get(snapshotNameOf(a))!)).toBe('A\\Run.chemsi');
  }, 60_000);
});

// ---------------------------------------------------------------- Find Structure in Files

describe('Find Structure in Files ▸ a password-protected file is listed with the reason', () => {
  it('says it has a password in the status line, and its index version is new', async () => {
    const at = '../src/library/file-index';
    const m = await import(/* @vite-ignore */ at) as typeof import('../src/library/file-index');
    const { PASSWORD_NOTE } = await import('../src/io/ooxml');
    const f = (m as { failedList?: (x: { path: string; why: string }[], n: (p: string) => string) => string }).failedList;
    expect(f).toBeTypeOf('function');
    const base = (p: string) => p.split('/').pop()!;
    expect(f!([{ path: '/Example Lab/a.xlsx', why: PASSWORD_NOTE }, { path: '/Example Lab/b.docx', why: 'damaged' }], base)).toBe('a.xlsx (has a password), b.docx');
  });
  it('indexes an older version again (a file an earlier build saw as empty is read once more)', async () => {
    const at = '../src/library/file-index';
    const m = await import(/* @vite-ignore */ at) as typeof import('../src/library/file-index');
    const old = JSON.stringify({ version: 6, files: { '/Example Lab/a.xlsx': { size: 10, modified: 1, read: 1, structures: [] } } });
    expect(Object.keys(m.parseIndex(old).files)).toEqual([]);
    expect(m.INDEX_VERSION).toBeGreaterThan(6);
  });
});
