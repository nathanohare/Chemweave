// @vitest-environment jsdom
//
// Outside-review fixes, round 6 (HTML paste, bookmarks and fields, the Word, RTF, ODT and ODS readers and writers, password
// notes, PowerPoint tables and groups, SI snapshots): one describe block for each item taken. Every file here is built in the
// test itself (simulated, not made by Word, LibreOffice, PowerPoint or any other program). The markup follows ECMA-376 Part 1
// (17.13.6 bookmarks, 17.16 fields, 17.15.1.29 documentProtection), the RTF 1.9.1 specification (\sect, \column, \intbl),
// ODF 1.3 Part 3 and [MS-DOC] 2.5.1 (the FIB's fEncrypted), [MS-XLS] 2.4.117 (FILEPASS), [MS-CFB].

import { describe, it, expect, vi } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, TAG, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { isDoc } from '../src/io/doc-sniff';
import { isXls } from '../src/io/sheet-sniff';
import { slideTablePrint } from '../src/io/native-print';
import { PackageReader, NS } from '../src/io/ooxml';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readOdt, writeOdt } from '../src/io/odt';
import { readOds } from '../src/io/ods';
import { readRtf } from '../src/io/rtf';
import { writeCfb } from '../src/io/cfb';
import { PASSWORD_NOTE } from '../src/io/ooxml';
import { readSheetFile } from '../src/io/sheet-files';
import { readDocumentFile } from '../src/io/doc-files';
import { foundInFile } from '../src/library/structures';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { JournalFolder } from '../src/si/journal';
import { molFacts } from '../src/si/chem';
import { readScene, sceneToDoc } from '../src/io/chem-formats';
import { ACS_1996 } from '../src/style';
import { setSnapshotFolder, snapshotNameOf, writeSnapshotDocx } from '../src/si/snapshot-docx';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { htmlToRich } from '../src/text/html';
import { listInfo } from '../src/text/paragraphs';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText, type DocObject } from '../src/document/document';
import { bookmarksOf, bookmarkPara, removeBookmark } from '../src/document/bookmarks';
import { fieldText } from '../src/document/fields';
import { officeTarget } from '../src/links';
import type { ParaStyle, TextRun, TableData } from '../src/model';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const deps: DocxDeps = { async picture() { return null as never; }, async svgToPng() { return PNG; } };
const popts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: { x1: b.x1 - 1, y1: b.y1 - 1, x2: b.x2 + 1, y2: b.y2 + 1 } } : null; },
  async svgToPng() { return PNG; },
};
const u8 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

/** A document of plain paragraphs, each with the paragraph settings given. */
function docOf(paras: { text: string; ps?: Partial<ParaStyle> }[]): DocText {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  const runs: TextRun[] = paras.map((p, i) => ({ ...N, text: p.text + (i < paras.length - 1 ? '\n' : '') }));
  return { ...d, runs, paras: paras.map((p) => paraFromStyle(d.styles.Normal, p.ps ?? {})) };
}
const nums = (html: string) => { const t = htmlToRich(html)!; return listInfo(t.paras).map((x) => x.marker); };

// ---------------------------------------------------------------- PowerPoint

/** A deck of two slides whose first has a table, one cell of it linked to the second slide; its bytes, with the zip's parts. */
async function linkTableDeck(): Promise<Uint8Array> {
  const host = new Doc();
  const d = Deck.blank(host);
  d.attach();
  d.addSlide('blank');
  const slideId = d.slides[1].id as number;
  const sd = d.docOf(0);
  sd.edit('table', () => {
    sd.addShape({ kind: 'table', x1: 40, y1: 40, x2: 240, y2: 110, table: { cols: [100, 100], rows: [[{ runs: [{ text: 'a', link: `#slide=${slideId}`, bold: true, size: 11 }] }, { runs: [{ text: 'b' }] }]], head: 0, lines: 'grid' } } as never);
  });
  const data: DeckData = { size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: d.docOf(i), notes: s.notes })) };
  return writePptx(data, popts);
}
const unescapeXml = (t: string) => t.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** The first cell's runs as the reader gives them back (the table as saved here: no underline or PowerPoint-formatting mark added, as for a table changed in PowerPoint). */
const readFirstCell = (bytes: Uint8Array) => {
  const shape = readPptx(bytes).slides[0].contents.shapes.find((x) => x.kind === 'table') as { table: TableData } | undefined;
  return shape?.table.rows[0][0].runs.map((r) => ({ ...r, link: r.link?.replace(/\d+$/, 'N') }));
};
const KEPT_CELL = [{ text: 'a', bold: true, size: 11, link: '#slide-n=N' }];

describe('PowerPoint ▸ a table cell with a slide link keeps its formatting on reopen', () => {
  it('stores a print of the cells that the reader finds the same', async () => {
    const bytes = await linkTableDeck();
    const r = new PackageReader(bytes);
    const slide = r.names().find((n) => /^ppt\/slides\/slide1\.xml$/.test(n))!;
    const xml = new DOMParser().parseFromString(r.text(slide)!, 'application/xml');
    const tbl = xml.getElementsByTagNameNS(NS.a, 'tbl')[0];
    // the saved print, from the table's own tag
    const tags = r.names().filter((n) => n.startsWith('ppt/tags/')).map((n) => r.text(n)!).join('');
    const model = tags.match(/val="(\{&quot;v&quot;:1,&quot;key&quot;[^"]*)"/);
    expect(model).not.toBeNull();
    const saved = JSON.parse(unescapeXml(model![1])) as { pt?: string };
    // (this build's print leaves the links out: they are put back on the cells when read)
    const now = slideTablePrint(tbl).text;
    expect(TAG.table).toBeTruthy();
    expect(saved.pt).toBe(now);
  });
  it('reads the table back as it was saved', async () => {
    expect(readFirstCell(await linkTableDeck())).toEqual(KEPT_CELL);
  });
  it('keeps the formatting of a deck saved by an earlier version, whose print is over the targets as written (relative to the slide)', async () => {
    const files = unzipSync(await linkTableDeck());
    const slidePath = 'ppt/slides/slide1.xml';
    const rels = strFromU8(files['ppt/slides/_rels/slide1.xml.rels']);
    const raw = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [/Id="([^"]*)"/.exec(m[0])![1], /Target="([^"]*)"/.exec(m[0])![1]]));
    expect([...raw.values()].some((t) => t === 'slide2.xml')).toBe(true);
    const tbl = new DOMParser().parseFromString(strFromU8(files[slidePath]), 'application/xml').getElementsByTagNameNS(NS.a, 'tbl')[0];
    const old = slideTablePrint(tbl, (rid) => raw.get(rid)).text;
    const tagPath = Object.keys(files).find((n) => n.startsWith('ppt/tags/') && strFromU8(files[n]).includes('&quot;pt&quot;'))!;
    const tag = strFromU8(files[tagPath]);
    const now = /&quot;pt&quot;:&quot;([^&]*)&quot;/.exec(tag)![1];
    expect(now).not.toBe(old);
    files[tagPath] = strToU8(tag.replace(`&quot;pt&quot;:&quot;${now}&quot;`, `&quot;pt&quot;:&quot;${old}&quot;`));
    expect(readFirstCell(zipSync(files))).toEqual(KEPT_CELL);
  });
});

// ---------------------------------------------------------------- HTML paste

describe('Copy and paste ▸ a list item wrapped in a paragraph keeps its restart', () => {
  it('reads 3, 3 for two items of value 3, as for tight items', () => {
    expect(nums('<ol><li value="3"><p>A</p></li><li value="3"><p>B</p></li></ol>')).toEqual(['3.', '3.']);
  });
  it('begins a second list again when its items are wrapped', () => {
    expect(nums('<ol><li><p>a</p></li></ol><ol><li><p>b</p></li></ol>')).toEqual(['1.', '1.']);
  });
});

describe('Copy and paste ▸ a numbered list after a list ending in a nested bullet begins again', () => {
  it('reads 1, bullet, 1', () => {
    const got = nums('<ol><li>a<ul><li>x</li></ul></li></ol><ol><li>b</li></ol>');
    expect(got[0]).toBe('1.');
    expect(got[got.length - 1]).toBe('1.');
  });
});

describe('Copy and paste ▸ very deeply nested HTML pastes no style or script text', () => {
  it('leaves out the style text past the depth limit', () => {
    const n = 260;
    const html = `${'<div>'.repeat(n)}Visible<style>.hidden-rule{color:red}</style><script>var hiddenCode=1</script>${'</div>'.repeat(n)}`;
    const got = htmlToRich(html);
    const text = (got?.runs ?? []).map((r) => r.text).join('');
    expect(text).toContain('Visible');
    expect(text).not.toContain('hidden-rule');
    expect(text).not.toContain('hiddenCode');
  }, 30_000);
});

describe('Copy and paste ▸ very deeply nested HTML keeps its line breaks and leaves out Word\'s list markers', () => {
  it('puts each paragraph and each break on its own line, and skips a marker between if and endif comments', () => {
    const n = 260;
    const html = `${'<div>'.repeat(n)}<p>One</p><p>Two<br>Three</p><p><!--[if !supportLists]--><span>1.</span><!--[endif]-->Item</p>${'</div>'.repeat(n)}`;
    const text = (htmlToRich(html)?.runs ?? []).map((r) => r.text).join('');
    expect(text.split('\n').map((l) => l.trim()).filter(Boolean)).toEqual(['One', 'Two', 'Three', 'Item']);
  }, 30_000);
});

// ---------------------------------------------------------------- bookmarks and fields

const markedBox = (kind: 'textbox' | 'note', name: string): DocObject => ({ kind, runs: [{ text: 'in the box' }], paras: [{ marks: [name] }], w: 100, float: { wrap: 'inline' } } as never);
/** A document of two paragraphs, the first holding one object. */
function withObject(o: DocObject): DocText {
  const d = docOf([{ text: '￼' }, { text: 'Second' }]);
  return { ...d, runs: [{ ...d.runs[0], obj: 1, text: '￼\n' }, { ...d.runs[1] }], objects: { 1: o } };
}

describe('Document ▸ Delete in the Bookmark dialog removes a bookmark in a text box or note', () => {
  it.each(['textbox', 'note'] as const)('removes a bookmark in a %s', (kind) => {
    const t = withObject(markedBox(kind, 'inbox'));
    expect(bookmarksOf(t).map((b) => b.name)).toEqual(['inbox']);
    const after = removeBookmark(t, 'inbox');
    expect(bookmarksOf(after)).toEqual([]);
    expect(bookmarkPara(after, 'inbox')).toBe(-1);
  });
});

describe('Document ▸ Cross-reference and Field find bookmarks in text boxes and notes and show their words', () => {
  it.each(['textbox', 'note'] as const)('PAGEREF finds a bookmark in a %s, as the dialog lists it', (kind) => {
    const t = withObject(markedBox(kind, 'inbox'));
    expect(bookmarksOf(t).map((b) => b.name)).toContain('inbox');
    const field = { kind: 'field', code: 'pageref', target: 'inbox' } as never;
    const text = fieldText(field, { runs: t.runs, paras: t.paras, objects: t.objects }, 1);
    expect(text).not.toMatch(/Error/);
  });
  it.each(['textbox', 'note'] as const)('REF shows the words of the marked paragraph in a %s, not those of the paragraph the %s is in', (kind) => {
    const t = withObject(markedBox(kind, 'inbox'));
    const field = { kind: 'field', code: 'ref', target: 'INBOX' } as never;
    expect(fieldText(field, { runs: t.runs, paras: t.paras, objects: t.objects }, 1)).toBe('in the box');
  });
  it('REF shows the words of the marked paragraph in a table cell', () => {
    const d = docOf([{ text: '￼' }]);
    const table: TableData = { cols: [60], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'one\ncell words' }], paras: [{}, { marks: ['incell'] }] }]] } as never;
    const t: DocText = { ...d, runs: [{ ...d.runs[0], obj: 1, text: '￼' }], objects: { 1: { kind: 'table', table } } };
    expect(fieldText({ kind: 'field', code: 'ref', target: 'incell' } as never, { runs: t.runs, paras: t.paras, objects: t.objects }, 0)).toBe('cell words');
  });
});

describe('Document ▸ links to bookmarks in text boxes, notes and tables are found by one lookup', () => {
  it('finds the paragraph of each of many nested bookmarks, and not a missing one', () => {
    const n = 400;
    const o = { kind: 'textbox', runs: [{ text: 'x' }], paras: Array.from({ length: n }, (_, i) => ({ marks: [`m${i}`] })), w: 100, float: { wrap: 'inline' } } as never;
    const t = withObject(o);
    expect(bookmarkPara(t, 'M399')).toBe(0);
    expect(bookmarkPara(t, 'none')).toBe(-1);
    // (an index, not a search of the list for each lookup: no call of find on a list per lookup)
    const find = vi.spyOn(Array.prototype, 'find');
    try {
      const found = Array.from({ length: n }, (_, i) => bookmarkPara(t, `m${i}`));
      expect(found.every((p) => p === 0)).toBe(true);
      expect(find.mock.calls.length).toBeLessThan(n / 10);
    } finally { find.mockRestore(); }
    expect(bookmarksOf(t)).toHaveLength(n);
  });
  it('does not take an index made for a text with runs as the index of one given none', () => {
    const t = withObject(markedBox('textbox', 'inbox'));
    expect(bookmarkPara(t, 'inbox')).toBe(0);
    // (no runs: the objects can't be placed in the text, so there is nothing to find)
    expect(bookmarkPara({ paras: t.paras, objects: t.objects }, 'inbox')).toBe(-1);
    // (other runs, the object gone from them)
    expect(bookmarkPara({ paras: t.paras, runs: [{ text: 'x' }], objects: t.objects }, 'inbox')).toBe(-1);
  });
});

// ---------------------------------------------------------------- Word

const plainDocx = async () => unzipSync(await writeDocx(docOf([{ text: 'Hello' }]), deps));

describe('Document ▸ a damaged settings part says its editing restriction was lost when it had one', () => {
  const SETTINGS = (inner: string) => `<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${inner}<w:unclosed></w:settings>`;
  const readWith = async (settings: string) => {
    const files = await plainDocx();
    files['word/settings.xml'] = strToU8(settings);
    return readDocx(zipSync(files));
  };
  it('says so in the warning when the part held documentProtection', async () => {
    const got = await readWith(SETTINGS('<w:documentProtection w:edit="readOnly" w:enforcement="1"/>'));
    expect(got.doc.runs.map((r) => r.text).join('')).toContain('Hello');
    expect(got.warnings.join(' ')).toContain('If the document had an editing restriction (Restrict Editing), it has none now.');
  });
  it('does not say so when it held no restriction', async () => {
    const got = await readWith(SETTINGS('<w:zoom w:percent="100"/>'));
    expect(got.warnings.join(' ')).toContain('A part of this file that holds its properties or settings was damaged');
    expect(got.warnings.join(' ')).not.toMatch(/Restrict Editing/);
  });
});

describe('Document ▸ a damaged custom properties part no longer stops a Word file opening', () => {
  it('reads the text and says a part was left out', async () => {
    const files = await plainDocx();
    files['docProps/custom.xml'] = strToU8('<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"><property><unclosed></Properties>');
    files['_rels/.rels'] = strToU8(strFromU8(files['_rels/.rels']).replace('</Relationships>', '<Relationship Id="rIdCust" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/></Relationships>'));
    files['[Content_Types].xml'] = strToU8(strFromU8(files['[Content_Types].xml']).replace('</Types>', '<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/></Types>'));
    const got = await readDocx(zipSync(files));
    expect(got.doc.runs.map((r) => r.text).join('')).toContain('Hello');
    expect(got.warnings.join(' ')).toContain('A part of this file that holds its properties or settings was damaged and was left out; the text was read.');
  });
});

/** A drawn table (one of this program's, in a Word file) with notes, as a document. */
const tableDoc = (notes: TextRun[]): DocText => {
  const d = docOf([{ text: '￼' }]);
  const table: TableData = { cols: [100, 100], rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]], head: 0, lines: 'grid', notes } as never;
  return { ...d, runs: [{ ...d.runs[0], obj: 1, text: '￼' }], objects: { 1: { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 200, y2: 40, table }] } } as never } };
};

describe('Document ▸ a link edited in Word in the notes of a drawn table is kept when the notes begin with a blank line or hold a text box', () => {
  /** The file's bytes with the address of its one web link changed, as an edit in Word would; `change` first changes the document's XML. */
  const relinked = async (notes: TextRun[], change = (x: string) => x) => {
    const files = unzipSync(await writeDocx(tableDoc(notes), deps));
    const doc = strFromU8(files['word/document.xml']);
    const rels = strFromU8(files['word/_rels/document.xml.rels']);
    const id = /Id="(rId\d+)"[^>]*Target="https:\/\/example\.org\/old"/.exec(rels)?.[1] ?? /Target="https:\/\/example\.org\/old"[^>]*Id="(rId\d+)"/.exec(rels)?.[1];
    expect(id).toBeTruthy();
    expect(doc).toContain(`r:id="${id}"`);
    files['word/document.xml'] = strToU8(change(doc));
    files['word/_rels/document.xml.rels'] = strToU8(rels.replace('https://example.org/old', 'https://example.org/new'));
    const back = await readDocx(zipSync(files));
    const shape = Object.values(back.doc.objects).find((o) => o.kind === 'drawing') as { contents: { shapes: { table?: TableData }[] } } | undefined;
    return (shape?.contents.shapes[0].table?.notes ?? []).map((r) => r.link).filter(Boolean);
  };
  it('reads the new address', async () => {
    expect(await relinked([{ text: '\nSecond line ', }, { text: 'link', link: 'https://example.org/old' }])).toEqual(['https://example.org/new']);
  });
  it('reads the new address when a text box is in the first line of the notes', async () => {
    const box = '<w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" style="width:60pt;height:20pt"><v:textbox><w:txbxContent><w:p><w:r><w:t>Box</w:t></w:r></w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r>';
    const links = await relinked([{ text: 'First line\nSecond ' }, { text: 'link', link: 'https://example.org/old' }], (x) => x.replace('First line</w:t></w:r>', `First line</w:t></w:r>${box}`));
    expect(links).toEqual(['https://example.org/new']);
  });
});

describe('Document ▸ NUMPAGES in a header or footer text box or nested table is saved with the page count', () => {
  const footer = async (objects: Record<number, DocObject>, run: TextRun) => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const body = { runs: [run], paras: [paraFromStyle(d.styles.Normal, {})] };
    const t: DocText = { ...d, runs: [{ ...N, text: 'Body' }], paras: [paraFromStyle(d.styles.Normal, {})], hf: { ...d.hf, bodies: { footer: body } }, objects };
    const files = unzipSync(await writeDocx(t, { ...deps, pageCount: () => 7 }));
    return Object.keys(files).filter((k) => /^word\/footer\d*\.xml$/.test(k)).map((k) => strFromU8(files[k])).join('');
  };
  const N = runStyleOf(newDocument().styles.Normal);
  it('shows 7 for a field in a text box', async () => {
    const box: DocObject = { kind: 'textbox', runs: [{ ...N, text: 'Pages ' }, objectRun(2, N)], w: 100, float: { wrap: 'inline' } } as never;
    expect(await footer({ 1: box, 2: { kind: 'field', code: 'numpages' } }, objectRun(1, N))).toMatch(/NUMPAGES[\s\S]*?<w:t[^>]*>7<\/w:t>/);
  });
  it('shows 7 for a field in a table inside a cell', async () => {
    const inner: TableData = { cols: [80], head: 0, lines: 'grid', rows: [[{ runs: [objectRun(3, N)] }]] };
    const outer: TableData = { cols: [80], head: 0, lines: 'grid', rows: [[{ runs: [objectRun(2, N)] }]] };
    expect(await footer({ 1: { kind: 'table', table: outer }, 2: { kind: 'table', table: inner }, 3: { kind: 'field', code: 'numpages' } }, objectRun(1, N))).toMatch(/NUMPAGES[\s\S]*?<w:t[^>]*>7<\/w:t>/);
  });
});

describe('Document ▸ a table bookmark is written once when a form field of its name is in a nested table', () => {
  it('writes the name once', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const inner: TableData = { cols: [60], head: 0, lines: 'grid', rows: [[{ runs: [objectRun(3, N)] }]] };
    const outer: TableData = { cols: [60], head: 0, lines: 'grid', rows: [[{ runs: [objectRun(2, N)] }]] };
    const t: DocText = { ...d, runs: [{ ...N, text: 'Lead\n' }, objectRun(1, N), { ...N, text: '\nAfter' }], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { marks: ['Fld1'] } as never), paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'table', table: outer }, 2: { kind: 'table', table: inner }, 3: { kind: 'form', type: 'text', name: 'Fld1', value: 'v' } } };
    const xml = strFromU8(unzipSync(await writeDocx(t, deps))['word/document.xml']);
    expect(xml.match(/w:name="Fld1"/g)?.length).toBe(1);
  });
});

// ---------------------------------------------------------------- RTF

const rtfDoc = (rtf: string) => readRtf(u8(rtf)).doc;
const tableCells = (d: DocText) => Object.values(d.objects).flatMap((o) => (o.kind === 'table' ? [o.table.rows.map((row) => row.map((c) => c.runs.map((r) => r.text).join('')))] : []));

describe('RTF reader ▸ a column or page break in a cell written before its row keeps the text in the table', () => {
  const ROW = '\\trowd\\cellx2000\\cellx4000\\row\\pard Z\\par}';
  it.each(['column', 'page'])('leaves both cells in the one row after a \\%s', (word) => {
    const d = rtfDoc(`{\\rtf1\\pard\\intbl One\\cell\\${word} After\\cell${ROW}`);
    expect(tableCells(d)).toEqual([[['One', 'After']]]);
    expect(d.paras.some((p) => !!p.section)).toBe(false);
  });
});

describe('RTF reader ▸ a section break after a stray table mark is kept, and one in a row\'s cells leaves the cells alone', () => {
  it('starts the second section at Two', () => {
    const d = rtfDoc('{\\rtf1\\pard\\intbl One\\sect\\pard Two\\par}');
    expect(d.paras.some((p) => !!p.section)).toBe(true);
    expect(d.runs.map((r) => r.text).join('')).toContain('Two');
  });
  it('keeps the cells of a row that a \\sect comes in, in the one row', () => {
    const d = rtfDoc('{\\rtf1\\pard\\intbl One\\cell\\sect After\\cell\\trowd\\cellx2000\\cellx4000\\row\\pard Z\\par}');
    expect(tableCells(d)).toEqual([[['One', 'After']]]);
    expect(d.paras.some((p) => !!p.section)).toBe(false);
  });
});

// ---------------------------------------------------------------- passwords

/** A legacy Word file's streams as a compound file: the magic number and the flags of its FIB; encrypted when `encrypted`. */
const legacyDoc = (encrypted: boolean) => { const wd = new Uint8Array(512); wd[0] = 0xec; wd[1] = 0xa5; wd[0x0b] = encrypted ? 1 : 0; return writeCfb([['WordDocument', wd], ['1Table', new Uint8Array(512)]]); };
/** A legacy Excel file's workbook stream: a BOF, then a FILEPASS record when `encrypted`, then EOF. */
const legacyXls = (encrypted: boolean) => {
  const recs = [[0x0809, new Uint8Array(8)], ...(encrypted ? [[0x002f, new Uint8Array(4)]] : []), [0x000a, new Uint8Array(0)]] as [number, Uint8Array][];
  const out: number[] = [];
  for (const [id, d] of recs) out.push(id & 255, id >> 8, d.length & 255, d.length >> 8, ...d);
  return writeCfb([['Workbook', new Uint8Array(out)]]);
};
const encryptedPackage = () => writeCfb([['EncryptionInfo', new Uint8Array(64)], ['EncryptedPackage', new Uint8Array(64)]]);
const sheetDeps = { settled: async () => {} } as never;

describe('Files ▸ a password-protected legacy Word or Excel file with another name is said to have a password', () => {
  const said = (p: Promise<unknown>) => expect(p).rejects.toThrow(PASSWORD_NOTE);
  it('says so for a Word file renamed .csv, .xlsx, .xlsm or .ods', async () => {
    for (const name of ['data.csv', 'data.xlsx', 'data.xlsm', 'data.ods']) await said(readSheetFile(legacyDoc(true), name, sheetDeps));
  });
  it('says so for an Excel file renamed .xlsx, .xlsm or .ods', async () => {
    for (const name of ['data.xlsx', 'data.xlsm', 'data.ods']) await said(readSheetFile(legacyXls(true), name, sheetDeps));
  });
  it('says so for an Excel file renamed .doc or .docx, and a Word file renamed .docx or .rtf', async () => {
    await said(readDocumentFile(legacyXls(true), 'report.doc'));
    await said(readDocumentFile(legacyXls(true), 'report.docx'));
    await said(readDocumentFile(legacyDoc(true), 'report.docx'));
    await said(readDocumentFile(legacyDoc(true), 'report.rtf'));
  });
  it('says so for a legacy file named .pptx, in the slides reader', () => {
    expect(() => readPptx(legacyDoc(true))).toThrow(PASSWORD_NOTE);
    expect(() => readPptx(legacyXls(true))).toThrow(PASSWORD_NOTE);
  });
  it('finds a FILEPASS record that comes after many other records', async () => {
    // (a workbook with 200 records of its own before it: the first dozens are not all that is looked at)
    const recs: [number, Uint8Array][] = [[0x0809, new Uint8Array(8)], ...Array.from({ length: 200 }, () => [0x00e1, new Uint8Array(2)] as [number, Uint8Array]), [0x002f, new Uint8Array(4)], [0x000a, new Uint8Array(0)]];
    const out: number[] = [];
    for (const [id, d] of recs) out.push(id & 255, id >> 8, d.length & 255, d.length >> 8, ...d);
    await said(readSheetFile(writeCfb([['Workbook', new Uint8Array(out)]]), 'data.csv', sheetDeps));
  });
  it('does not take a file with no password for one', async () => {
    expect(isDoc(legacyDoc(false))).toBe(true);
    expect(isXls(legacyXls(false))).toBe(true);
    await expect(readSheetFile(legacyDoc(false), 'data.csv', sheetDeps)).resolves.toBeTruthy();
  });
});

describe('Files ▸ Find Structure in Files says a protected file has a password', () => {
  it.each([['a new Office file', () => encryptedPackage(), 'protected.docx'], ['an old Word file', () => legacyDoc(true), 'old.doc'], ['an old Excel file', () => legacyXls(true), 'old.xlsx'], ['an old Word file named .xlsx', () => legacyDoc(true), 'old.xlsx']] as const)('%s', async (_n, make, name) => {
    await expect(foundInFile(make(), name, {} as never)).rejects.toThrow(PASSWORD_NOTE);
  });
});

describe('Files ▸ the OpenDocument readers say a protected file has a password', () => {
  it('readOdt and readOds say a protected file has a password, not that they are damaged', () => {
    expect(() => readOdt(encryptedPackage())).toThrow(PASSWORD_NOTE);
    expect(() => readOds(encryptedPackage())).toThrow(PASSWORD_NOTE);
    expect(() => readOdt(legacyDoc(true))).toThrow(PASSWORD_NOTE);
    expect(() => readOds(legacyXls(true))).toThrow(PASSWORD_NOTE);
  });
});

// ---------------------------------------------------------------- OpenDocument

const ODF = 'urn:oasis:names:tc:opendocument:xmlns';
const odtFiles = (body: string, extra: Record<string, string> = {}): Uint8Array => zipSync({
  mimetype: strToU8('application/vnd.oasis.opendocument.text'),
  'content.xml': strToU8(`<?xml version="1.0"?><office:document-content xmlns:office="${ODF}:office:1.0" xmlns:text="${ODF}:text:1.0" xmlns:draw="${ODF}:drawing:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="${ODF}:svg-compatible:1.0" xmlns:table="${ODF}:table:1.0"><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
  ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, strToU8(v)])),
});

describe('ODT reader ▸ a very deeply nested drawn shape leaves its text out of the body', () => {
  const shape = '<draw:custom-shape><text:p>Shape text</text:p></draw:custom-shape>';
  it.each([1, 63, 64, 65, 70])('keeps the text of a shape in %i nested sections out, and the text round it in', (n) => {
    const body = `<text:p>Head</text:p>${'<text:section>'.repeat(n)}<text:p>Body</text:p>${shape}${'</text:section>'.repeat(n)}<text:p>Tail</text:p>`;
    const text = readOdt(odtFiles(body)).doc.runs.map((r) => r.text).join('');
    expect(text).toContain('Head');
    expect(text).toContain('Body');
    expect(text).toContain('Tail');
    expect(text).not.toContain('Shape text');
  });
});

describe('ODT and ODS readers ▸ a styles part that fails to parse is said to be damaged', () => {
  const bad = '<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"><office:styles><unclosed></office:styles>';
  it('warns for a text document', () => {
    const got = readOdt(odtFiles('<text:p>Hello</text:p>', { 'styles.xml': bad }));
    expect(got.warnings.join(' ')).toMatch(/styles/i);
  });
  it('warns for a spreadsheet', () => {
    const files = zipSync({
      mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'),
      'content.xml': strToU8(`<?xml version="1.0"?><office:document-content xmlns:office="${ODF}:office:1.0" xmlns:table="${ODF}:table:1.0" xmlns:text="${ODF}:text:1.0"><office:body><office:spreadsheet><table:table table:name="S"><table:table-row><table:table-cell office:value-type="string"><text:p>a</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`),
      'styles.xml': strToU8(bad),
    });
    expect(readOds(files).warnings.join(' ')).toMatch(/styles/i);
  });
});

describe('ODT reader ▸ a link in text nested past 64 inline levels is kept', () => {
  it('keeps the link on the deep words', () => {
    const n = 70;
    const body = `<text:p>${'<text:span>'.repeat(n)}<text:a xlink:href="https://example.org/deep" xlink:type="simple">deep words</text:a>${'</text:span>'.repeat(n)}</text:p>`;
    const runs = readOdt(odtFiles(body)).doc.runs;
    const linked = runs.filter((r) => r.link).map((r) => `${r.text}|${r.link}`);
    expect(linked).toEqual(['deep words|https://example.org/deep']);
  });
});

describe('ODT writer ▸ NUMPAGES in a table title or notes is written with the page count', () => {
  it('writes 7, not 1', async () => {
    const N = runStyleOf(newDocument().styles.Normal);
    const d = docOf([{ text: '\uFFFC' }]);
    const table: TableData = { cols: [60], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'a' }] }]], notes: [{ ...N, text: 'of ' }, objectRun(2, N)] } as never;
    const t: DocText = { ...d, runs: [{ ...d.runs[0], obj: 1, text: '\uFFFC' }], objects: { 1: { kind: 'table', table }, 2: { kind: 'field', code: 'numpages' } } };
    const files = unzipSync(await writeOdt(t, { pageCount: 7 }));
    expect(strFromU8(files['content.xml'])).toMatch(/of <\/text:span><text:span[^>]*>7<\/text:span>/);
  });
});

// ---------------------------------------------------------------- links

describe('Files ▸ a web or e-mail link with a broken or control character is written as the file gives it back', () => {
  it('replaces the lone half with U+FFFD in a relationship target', () => {
    const t = officeTarget('https://example.org/a\uD800b');
    expect(t).toBe('https://example.org/a\uFFFDb');
    expect(officeTarget('mailto:jdoe@example.org?subject=\uDC00x')).toBe('mailto:jdoe@example.org?subject=\uFFFDx');
    // (a pair is kept)
    expect(officeTarget('https://example.org/\uD83D\uDE00')).toBe('https://example.org/\uD83D\uDE00');
  });
  it('leaves out the characters XML cannot hold and makes a tab or line break the space an attribute reads it as', () => {
    expect(officeTarget('https://example.org/a\u0001b\uFFFEc\uFFFFd')).toBe('https://example.org/abcd');
    expect(officeTarget('https://example.org/a\tb')).toBe('https://example.org/a b');
    expect(officeTarget('https://example.org/a\r\nb\rc\nd')).toBe('https://example.org/a b c d');
  });
  it('is the target a Word file gives back, so a drawn table with such a link is not taken as edited', async () => {
    const link = 'https://example.org/a\u0001b\tc';
    const t = tableDoc([{ text: 'see ' }, { text: 'link', link }]);
    const files = unzipSync(await writeDocx(t, deps));
    const rels = strFromU8(files['word/_rels/document.xml.rels']);
    const read = (await readDocx(zipSync(files))).doc;
    const shape = Object.values(read.objects).find((o) => o.kind === 'drawing') as { contents: { shapes: { table?: TableData }[] } };
    // (the saved link is kept: the target read back is the one written)
    expect(shape.contents.shapes[0].table?.notes?.find((r) => r.link)?.link).toBe(link);
    expect(rels).toContain(`Target="${officeTarget(link)}"`);
  });
});

// ---------------------------------------------------------------- SI snapshots

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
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
const snapHost = () => ({
  compileHost: () => ({
    contentsOf: (mol: string) => { const s = readScene('mol', mol); return s ? sceneToDoc(s, ACS_1996).doc.contents() : null; },
    sizeOf: () => null,
    facts: async (mols: (string | null)[]) => mols.map((m) => (m ? molFacts(RDKit, m) : null)),
  }),
  docx: (doc: DocText) => writeDocx({ ...doc, drawingStyle: { ...ACS_1996 } } as never, deps, 'SI'),
});

// (the exports added in this round, by a name that is not a literal: the file loads on a build without them)
const snapMod = async () => { const m = '../src/si/snapshot-docx'; return (await import(/* @vite-ignore */ m)) as { snapshotSource: (b: Uint8Array) => string | null; sourceAsStored: (n: string) => string }; };
const rdkit = async () => { RDKit ??= await createRequire(import.meta.url)('@rdkit/rdkit')(); };

describe('SI Project ▸ a snapshot another project file made under the same name is not overwritten', () => {
  it.each(['Cost $$ run', 'Cost $\' run $` $& $1', 'Run\u0001 two', 'Tab\there'])('goes on writing its own snapshot when the project file is named %j', async (stem) => {
    await rdkit();
    const beside = new MemoryFolder('Projects');
    const a = await SiProject.open(new JournalFolder(exampleFolder()));
    a.file = `/home/jdoe/Projects/${stem}.chemsi`;
    setSnapshotFolder(a, beside);
    const name = snapshotNameOf(a);
    const made = await writeSnapshotDocx(a, snapHost());
    expect(made).toMatchObject({ name });
    // (what the file says it is of is what is written, whole)
    const { snapshotSource, sourceAsStored } = await snapMod();
    expect(snapshotSource(beside.files.get(name)!)).toBe(sourceAsStored(stem + '.chemsi'));
    expect(await writeSnapshotDocx(a, snapHost(), made as never)).toMatchObject({ name });
    expect(await writeSnapshotDocx(a, snapHost())).toMatchObject({ name });
  }, 60_000);
  it('goes on writing its own snapshot when the project file is renamed in its case only', async () => {
    await rdkit();
    const beside = new MemoryFolder('Projects');
    const a = await SiProject.open(new JournalFolder(exampleFolder()));
    a.file = '/home/jdoe/Projects/Run.chemsi';
    setSnapshotFolder(a, beside);
    const first = await writeSnapshotDocx(a, snapHost());
    expect(first).toMatchObject({ name: snapshotNameOf(a) });
    a.file = '/home/jdoe/Projects/run.chemsi';
    // (as on a system that ignores case: the file is the same file, and its snapshot too)
    beside.files.set(snapshotNameOf(a), beside.files.get((first as { name: string }).name)!);
    expect(await writeSnapshotDocx(a, snapHost())).toMatchObject({ name: snapshotNameOf(a) });
  }, 60_000);
  it('says a lone surrogate half in the name as the zip text has it', async () => {
    const { sourceAsStored } = await snapMod();
    expect(sourceAsStored('a\uD800b\u0001c.chemsi')).toBe('a\uFFFDbc.chemsi');
  });
  it('leaves the first project\'s snapshot as it is', async () => {
    await rdkit();
    const beside = new MemoryFolder('Projects');
    const a = await SiProject.open(new JournalFolder(exampleFolder()));
    const b = await SiProject.open(new JournalFolder(exampleFolder()));
    a.file = '/home/jdoe/Projects/Run.CHEMSI';
    setSnapshotFolder(a, beside);
    const name = snapshotNameOf(a);
    // (a second project file named after the first one's mark makes the same snapshot name)
    b.file = `/home/jdoe/Projects/${name.replace(' (Snapshot).docx', '')}.chemsi`;
    setSnapshotFolder(b, beside);
    expect(snapshotNameOf(b)).toBe(name);
    expect(await writeSnapshotDocx(a, snapHost())).toMatchObject({ name });
    const first = beside.files.get(name)!;
    expect(await writeSnapshotDocx(b, snapHost())).toBe('theirs');
    expect(beside.files.get(name)).toBe(first);
    // (and the first project goes on writing its own)
    expect(await writeSnapshotDocx(a, snapHost())).toMatchObject({ name });
  }, 60_000);
});

// ---------------------------------------------------------------- PowerPoint groups

describe('PowerPoint ▸ a group whose only animated picture, or its trigger, could not be written is still grouped', () => {
  /** A slide of a picture that can't be written and two boxes, all in one group, with `anims` made from the picture's id and the first box's. */
  const grouped = async (anims: (lost: number, box: number) => unknown[]) => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    const doc = d.docOf(0);
    let lost = 0, box = 0;
    doc.edit('make', () => {
      lost = doc.addShape({ kind: 'picture', x1: 50, y1: 50, x2: 100, y2: 100, src: 'not a picture', px: { w: 1, h: 1 } } as never).id;
      box = doc.addShape({ kind: 'geo', geo: 'rect', x1: 120, y1: 50, x2: 200, y2: 100, color: '#000000' } as never).id;
      doc.addShape({ kind: 'geo', geo: 'rect', x1: 220, y1: 50, x2: 300, y2: 100, color: '#000000' } as never);
    });
    const ids = [...doc.shapes.values()].map((s) => s.id);
    doc.edit('group', () => { for (const id of ids) (doc.shapes.get(id) as { grp?: number }).grp = 1; });
    const data: DeckData = { size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: d.docOf(i), notes: s.notes, anims: i === 0 ? anims(lost, box) as never : undefined })) };
    // (the picture can't be written: an animation that aims at it, or is triggered by it, aims at nothing)
    const bytes = await writePptx(data, { ...popts, async svgToPng() { throw new Error('no'); } });
    const r = new PackageReader(bytes);
    return r.text(r.names().find((n) => n === 'ppt/slides/slide1.xml')!)!;
  };
  it('groups the rest when the animated picture is the one lost', async () => {
    expect(await grouped((lost) => [{ target: { kind: 'shape', id: lost }, effect: 'fade', start: 'click' }])).toContain('<p:grpSp>');
  });
  it('groups the rest when the animation is triggered by the picture that is lost', async () => {
    expect(await grouped((lost, box) => [{ target: { kind: 'shape', id: box }, trigger: { kind: 'shape', id: lost }, effect: 'fade', start: 'click' }])).toContain('<p:grpSp>');
  });
  it('does not group a shape that is animated and written', async () => {
    expect(await grouped((_lost, box) => [{ target: { kind: 'shape', id: box }, effect: 'fade', start: 'click' }])).not.toContain('<p:grpSp>');
  });
});

describe('Under the hood ▸ the password probe copies no streams', () => {
  it('names the streams of a compound file and gives the start of only those asked for', async () => {
    // (the module by a name that is not a literal: the file loads on a build without cfbPeek)
    const mod = '../src/io/cfb';
    const { cfbPeek } = (await import(/* @vite-ignore */ mod)) as { cfbPeek: (b: Uint8Array, heads: Record<string, number>) => Map<string, Uint8Array> };
    const fill = (n: number, v: number) => new Uint8Array(n).fill(v);
    // (a big stream, a middling one and a small one, which is in the mini stream)
    const file = writeCfb([['Workbook', fill(200_000, 1)], ['Pictures', fill(60_000, 2)], ['Small', fill(100, 3)], ['Note', fill(300, 4)]]);
    const got = cfbPeek(file, { Workbook: 512, Note: 64 });
    expect([...got.keys()].sort()).toEqual(['Note', 'Pictures', 'Small', 'Workbook']);
    expect(got.get('Workbook')).toEqual(fill(512, 1));
    expect(got.get('Note')).toEqual(fill(64, 4));
    expect(got.get('Pictures')!.length).toBe(0);
    expect(got.get('Small')!.length).toBe(0);
    // (and the probe's answers are the same as ever)
    expect(isDoc(legacyDoc(false))).toBe(true);
    expect(isDoc(encryptedPackage())).toBe(false);
  });
});

describe('Under the hood ▸ saving a Word file with a very large number of objects in a text box', () => {
  it('writes a footer text box that holds 20,000 objects without handing them all to one call of push', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const box: DocObject = { kind: 'textbox', runs: Array.from({ length: 20_000 }, (_, i) => objectRun(10 + i, N)), w: 100, float: { wrap: 'inline' } } as never;
    const body = { runs: [objectRun(1, N)], paras: [paraFromStyle(d.styles.Normal, {})] };
    const t: DocText = { ...d, runs: [{ ...N, text: 'Body' }], paras: [paraFromStyle(d.styles.Normal, {})], hf: { ...d.hf, bodies: { footer: body } }, objects: { 1: box, ...Object.fromEntries(Array.from({ length: 20_000 }, (_, i) => [10 + i, { kind: 'field', code: 'numpages' }])) } };
    // (a spread of a long list into push runs out of stack past about 100,000 items in a browser or Node: here any push of over 5,000 at once is refused, so the test is quick wherever it runs)
    const push = Array.prototype.push;
    Array.prototype.push = function (this: unknown[], ...items: unknown[]) {
      if (items.length > 5000) throw new RangeError('push of a long list at once');
      return push.apply(this, items);
    } as typeof push;
    try {
      const files = unzipSync(await writeDocx(t, { ...deps, pageCount: () => 7 }));
      expect(Object.keys(files).some((k) => /^word\/footer\d*\.xml$/.test(k))).toBe(true);
    } finally { Array.prototype.push = push; }
  }, 60_000);
});
