// @vitest-environment jsdom
//
// Fixes found by a second look at the Word, RTF, ODT, .doc, PowerPoint and shell work: one describe block for each item.
// Every file here is built in the test itself (simulated, not made by Word, LibreOffice or any other program).
// Word's XML is ECMA-376 Part 1 (17.9 numbering: w:num, w:lvlOverride, w:startOverride; 17.13.6 bookmarks; 17.16 fields and
// hyperlinks); RTF is the 1.9.1 spec (\page, \bkmkstart); ODF is 1.3 Part 3 (5.4 text:section, 6.1.7 text:span, 6.5 text:bookmark,
// 9 tables, 4.3 meta.xml); .doc is [MS-DOC] (2.5.4 FibRgLw97 ccpFtn and ccpHdd, PlcfFndTxt).

import { describe, it, expect, vi } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readOdt, zipFiles } from '../src/io/odt';
import { readRtf } from '../src/io/rtf';
import { readDoc } from '../src/io/doc-binary';
import { cfbStreams, writeCfb } from '../src/io/cfb';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { PASSWORD_NOTE } from '../src/io/ooxml';
import { readSheetFile } from '../src/io/sheet-files';
import { readDocumentFile, writeDocumentFile } from '../src/io/doc-files';
import { readOds } from '../src/io/ods';
import { snapshotNameOf, setSnapshotFolder } from '../src/si/snapshot-docx';
import { MemoryFolder } from '../src/si/folder';
import type { SiProject } from '../src/si/project';
import { officeTarget } from '../src/links';
import { Deck } from '../src/deck/deck';
import { type Anim } from '../src/deck/animation';
import { Doc, type Shape, type TableData, type ParaStyle, type TextRun } from '../src/model';
import { htmlToRich } from '../src/text/html';
import { continuesLine, lineGroups, listInfo, numberedAsShown } from '../src/text/paragraphs';
import { countText, countedDocText } from '../src/document/word-count';
import { bookmarkPara } from '../src/document/bookmarks';
import { newDocument, objectRun, paraFromStyle, runStyleOf, OBJECT_CHAR, type DocText } from '../src/document/document';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { writeRtf } from '../src/io/rtf';
import { makeDoc } from './doc-binary-maker';
import { emptyTable } from '../src/table';
import * as rt from '../src/richtext';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const deps: DocxDeps = { async picture() { return null as never; }, async svgToPng() { return PNG; } };
const rtfBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const partOf = (files: Record<string, Uint8Array>, name: string) => strFromU8(files[name]);

/**
 * How long work takes as it grows: `run(n)` and `run(4n)`, each the best of two. Work in step with its size takes about four
 * times as long for four times the size, work that grows as its square about sixteen times; a slow machine slows both alike,
 * which an absolute time does not allow for. Returns the ratio.
 */
async function growth(run: (n: number) => unknown, n: number): Promise<number> {
  const time = async (size: number) => {
    let best = Infinity;
    for (let k = 0; k < 2; k++) { const t0 = performance.now(); await run(size); best = Math.min(best, performance.now() - t0); }
    return best;
  };
  await run(Math.max(1, Math.floor(n / 4)));
  const small = await time(n);
  const large = await time(4 * n);
  return large / Math.max(small, 20);
}
/** The ratio above which work counts as growing faster than its size (linear is about 4, a square about 16). */
const LINEAR_LIMIT = 10;

/** A document of plain paragraphs, each with the paragraph settings given. */
function docOf(paras: { text: string; ps?: Partial<ParaStyle> }[]): DocText {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  const runs: TextRun[] = paras.map((p, i) => ({ ...N, text: p.text + (i < paras.length - 1 ? '\n' : '') }));
  return { ...d, runs, paras: paras.map((p) => paraFromStyle(d.styles.Normal, p.ps ?? {})) };
}

// ---------------------------------------------------------------- Open

describe('Open ▸ a file with a password is said so, whatever its name', () => {
  // a compound file holding EncryptionInfo and EncryptedPackage ([MS-OFFCRYPTO] 2.3.4.4)
  const encrypted = writeCfb([['EncryptionInfo', new Uint8Array(8)], ['EncryptedPackage', new Uint8Array(16)]]);
  function workspace() {
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (s: string, n: number) => s.length * n * 0.5,
      sheets: { read: async () => { throw new Error('read as a sheet'); }, write: async () => '' },
      documents: { read: async () => { throw new Error('read as a document'); }, write: async () => new Uint8Array() },
    };
    return new Workspace(new Doc(), hooks);
  }
  it.each(['Table.csv', 'Table.tsv', 'Notes.txt', 'Set.sdf', 'Set.sd', 'Template.xltx', 'Template.xltm', 'Letter.rtf', 'Old.doc', 'Old.xls'])('says so for %s, before any reader sees it', async (name) => {
    const said: string[] = [];
    const alert = vi.spyOn(window, 'alert').mockImplementation((m?: unknown) => { said.push(String(m)); });
    try {
      expect(await workspace().openBytes(encrypted, name)).toBe(false);
    } finally { alert.mockRestore(); }
    expect(said).toEqual([`Could not open ${name}: ${PASSWORD_NOTE}`]);
  });
});

// ---------------------------------------------------------------- HTML paste and copy

describe('HTML paste ▸ a list item that begins again at the number the item before had', () => {
  it('reads <li value=3> twice as 3 and 3', () => {
    const got = htmlToRich('<ol><li value="3">A</li><li value="3">B</li></ol>');
    expect(listInfo(got!.paras).map((x) => x.n)).toEqual([3, 3]);
  });
  it('reads Word\'s consecutive "3." items as 3 and 3', () => {
    const item = (n: string, t: string) => `<p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>${n}.<span>&nbsp; </span></span><![endif]>${t}</p>`;
    const got = htmlToRich(`${item('3', 'a')}${item('3', 'b')}${item('4', 'c')}`);
    expect(listInfo(got!.paras).map((x) => x.n)).toEqual([3, 3, 4]);
  });
  it('still counts on for items with no number of their own, and starts a list at its first item\'s number with no restart', () => {
    expect(listInfo(htmlToRich('<ol><li value="3">A</li><li>B</li></ol>')!.paras).map((x) => x.n)).toEqual([3, 4]);
    expect(htmlToRich('<ol start="4"><li>d</li><li>e</li></ol>')!.paras).toEqual([{ list: 'number', startAt: 4 }, { list: 'number' }]);
  });
});

describe('Copy ▸ a numbered item that restarts at the number the one before it shows', () => {
  it('keeps 3, 3 when the items are copied for another program', () => {
    // (the second item restarts the numbering at 3 as the first one does: 1, 2, 3, 3 as shown)
    const all: ParaStyle[] = [{ list: 'number', startAt: 1, restart: true }, { list: 'number' }, { list: 'number' }, { list: 'number', startAt: 3 }];
    expect(listInfo(all).map((x) => x.n)).toEqual([1, 2, 3, 3]);
    const sel = all.slice(2);
    expect(listInfo(numberedAsShown(all, 2, sel)).map((x) => x.n)).toEqual([3, 3]);
  });
  it('shows what a longer list shows, item for item', () => {
    const all: ParaStyle[] = [{ list: 'number' }, { list: 'number' }, { list: 'number', startAt: 2 }, { list: 'number', startAt: 4 }, { list: 'number' }, { list: 'number' }];
    const shown = listInfo(all).slice(1).map((x) => x.n);
    expect(shown).toEqual([2, 2, 4, 5, 6]);
    expect(listInfo(numberedAsShown(all, 1, all.slice(1))).map((x) => x.n)).toEqual(shown);
  });
});

describe('HTML paste ▸ an enormous Word list level is clamped, not an error', () => {
  const item = (level: string) => `<p class=MsoListParagraph style='mso-list:l0 level${level} lfo1'><![if !supportLists]><span style='mso-list:Ignore'>1.<span>&nbsp; </span></span><![endif]>text</p>`;
  it.each(['99999999999', '9'.repeat(400), '9'.repeat(40)])('pastes the text with a level of %s digits as the deepest level', (digits) => {
    const level = digits;
    const got = htmlToRich(item(level));
    expect(got).not.toBeNull();
    expect(rt.plainText(got!.runs)).toBe('text');
    // (its number is 1. at that level, not the i. a list has there by itself)
    expect(got!.paras[0]).toEqual({ list: 'number', level: 8, scheme: expect.any(String) });
    expect(listInfo(got!.paras)[0].marker).toBe('1.');
  });
});

// ---------------------------------------------------------------- Review ▸ Word Count (already counts so)

describe('Status bar ▸ words either side of an inline object are two words', () => {
  it('counts before[object]after as 2, as Review ▸ Word Count does', () => {
    expect(countText(`before${OBJECT_CHAR}after`).words).toBe(2);
  });
  it('counts so on the status bar\'s own path too (the counted text of a document with an inline object)', () => {
    const N = runStyleOf(newDocument().styles.Normal);
    const t = { runs: [{ ...N, text: 'before' }, objectRun(1, N), { ...N, text: 'after' }], objects: { 1: { kind: 'field', code: 'page' } } as DocText['objects'] };
    expect(countText(countedDocText(t)).words).toBe(2);
  });
});

// ---------------------------------------------------------------- DOCX writer

describe('DOCX writer ▸ restarting an inner list level restarts only that level', () => {
  const numIdsOf = (xml: string) => [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((m) => /<w:numId w:val="(\d+)"/.exec(m[0])?.[1]);
  const d = docOf([
    { text: 'One', ps: { list: 'number' } },
    { text: 'Dot', ps: { list: 'bullet', level: 1 } },
    { text: 'Sub', ps: { list: 'number', level: 1 } },
    { text: 'Two', ps: { list: 'number' } },
  ]);
  it('writes one start override, on the inner level, in the list that item uses', async () => {
    const files = unzipSync(await writeDocx(d, deps));
    const ids = numIdsOf(partOf(files, 'word/document.xml'));
    const numbering = partOf(files, 'word/numbering.xml');
    const from = numbering.indexOf(`<w:num w:numId="${ids[2]}">`);
    const num = numbering.slice(from, numbering.indexOf('</w:num>', from));
    expect([...num.matchAll(/<w:lvlOverride w:ilvl="(\d)"><w:startOverride w:val="(\d+)"\/><\/w:lvlOverride>/g)].map((m) => [m[1], m[2]])).toEqual([['1', '1']]);
  });
  it('numbers the next outer item 2, as it was before the save', async () => {
    const { doc } = await readDocx(await writeDocx(d, deps));
    expect(listInfo(doc.paras).map((x) => x.marker)).toEqual(['1.', '–', 'a.', '2.']);
  });
});

describe('DOCX writer ▸ a bookmark moved onto a table\'s paragraph is written', () => {
  const table: TableData = { cols: [60], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }]] };
  const doc = (): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    return { ...d, runs: [{ ...N, text: 'Lead\n' }, objectRun(1, N), { ...N, text: '\nAfter' }], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { marks: ['tbl'] } as never), paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'table', table } } };
  };
  it('writes the bookmark just before the table and finds it again on the table\'s paragraph', async () => {
    const bytes = await writeDocx(doc(), deps);
    const xml = partOf(unzipSync(bytes), 'word/document.xml');
    expect(xml).toMatch(/<w:bookmarkStart w:id="\d+" w:name="tbl"\/><w:bookmarkEnd w:id="\d+"\/><w:tbl>/);
    expect(bookmarkPara((await readDocx(bytes)).doc, 'tbl')).toBe(1);
  });
});

describe('DOCX writer ▸ a list item with very many continuation paragraphs is saved in linear time', () => {
  const save = async (n: number) => writeDocx(docOf([{ text: 'Item', ps: { list: 'number' as const } }, ...Array.from({ length: n }, () => ({ text: 'x', ps: { list: 'number' as const, cont: true } }))]), deps);
  it('takes about four times as long for four times the paragraphs, not sixteen', async () => {
    expect(await growth(save, 12000)).toBeLessThan(LINEAR_LIMIT);
  }, 120000);
  it('writes every continuation paragraph', async () => {
    expect((partOf(unzipSync(await save(3000)), 'word/document.xml').match(/<w:p[ >]/g) ?? []).length).toBeGreaterThanOrEqual(3000);
  });
});

describe('DOCX writer ▸ a header\'s or footer\'s NUMPAGES is saved with the page count', () => {
  it('shows the laid-out count as the field\'s saved result, as the body\'s does', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const body = { runs: [{ ...N, text: 'Page count: ' }, objectRun(1, N)], paras: [paraFromStyle(d.styles.Normal, {})] };
    const t: DocText = { ...d, runs: [{ ...N, text: 'Body' }], paras: [paraFromStyle(d.styles.Normal, {})], hf: { ...d.hf, bodies: { footer: body } }, objects: { 1: { kind: 'field', code: 'numpages' } } };
    const files = unzipSync(await writeDocx(t, { ...deps, pageCount: () => 7 }));
    const footer = Object.keys(files).filter((k) => /^word\/footer\d*\.xml$/.test(k)).map((k) => partOf(files, k)).join('');
    expect(footer).toContain('NUMPAGES');
    expect(footer).toMatch(/NUMPAGES[\s\S]*?<w:t[^>]*>7<\/w:t>/);
  });
});

describe('DOCX writer ▸ a saved table\'s link with a lone surrogate does not stop the save', () => {
  it('officeTarget turns the lone half into the replacement character', () => {
    expect(officeTarget('docs/a\uD800b.docx')).toBe('docs/a%EF%BF%BDb.docx');
    expect(officeTarget('docs/\uDC00.docx')).toBe('docs/%EF%BF%BD.docx');
    // (a pair is one character)
    expect(officeTarget('docs/🧪.docx')).toBe('docs/%F0%9F%A7%AA.docx');
  });
  it('saves a drawn table whose model holds such a link', async () => {
    const files = await ownDocx((t) => { t.rows[0][0] = { runs: [{ text: 'cell', link: 'docs/a\uD800b.docx' }] }; });
    expect(partOf(files, 'word/_rels/document.xml.rels')).toContain('Target="docs/a%EF%BF%BDb.docx"');
  });
});

// ---------------------------------------------------------------- DOCX: drawn tables

/** A drawn table (a drawing that is one table) saved here, `edit` having changed its table first. */
async function ownDocx(edit: (t: TableData) => void, drawnTitle?: string): Promise<Record<string, Uint8Array>> {
  const d = newDocument();
  const n = runStyleOf(d.styles.Normal);
  const table = emptyTable(2, 2, 10);
  if (drawnTitle) table.title = [{ text: drawnTitle }];
  edit(table);
  const obj = { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 200, y2: 40, table }] } as never } as DocText['objects'][number];
  const doc: DocText = { ...d, runs: [objectRun(1, n)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: obj } };
  return unzipSync(await writeDocx(doc, deps));
}
const drawnTableOf = (d: DocText): TableData => {
  const o = Object.values(d.objects).find((x) => x.kind === 'drawing');
  return (o?.kind === 'drawing' ? o.contents.shapes[0]?.table : undefined) as TableData;
};

describe('DOCX reader ▸ a bookmark on a later line of a drawn table\'s title is kept', () => {
  it('keeps the bookmarks of every title line on the table\'s paragraph', async () => {
    const files = await ownDocx(() => {}, 'First line\nSecond line');
    let xml = partOf(files, 'word/document.xml');
    // a bookmark Word added on the second title line
    const at = xml.indexOf('Second line');
    const from = xml.lastIndexOf('<w:p>', at) >= 0 ? xml.lastIndexOf('<w:p>', at) : xml.lastIndexOf('<w:p ', at);
    const open = xml.indexOf('>', from) + 1;
    xml = xml.slice(0, open) + '<w:bookmarkStart w:id="901" w:name="second"/><w:bookmarkEnd w:id="901"/>' + xml.slice(open);
    files['word/document.xml'] = strToU8(xml);
    const { doc } = await readDocx(zipSync(files));
    expect(rt.plainText(drawnTableOf(doc).title ?? [])).toBe('First line\nSecond line');
    expect(bookmarkPara(doc, 'second')).toBe(0);
    expect(rt.plainText(doc.runs)).not.toContain('Second line');
  });
});

describe('DOCX reader ▸ a link address changed in Word in a drawn table\'s cell is read', () => {
  it('reads the new address, not the one the model kept', async () => {
    const files = await ownDocx((t) => { t.rows[0][0] = { runs: [{ text: 'cell', link: 'https://example.org/a' }] }; });
    const rels = partOf(files, 'word/_rels/document.xml.rels');
    expect(rels).toContain('https://example.org/a');
    files['word/_rels/document.xml.rels'] = strToU8(rels.replace('https://example.org/a', 'https://example.org/b'));
    const { doc } = await readDocx(zipSync(files));
    expect(drawnTableOf(doc).rows[0][0].runs.find((r) => r.text.includes('cell'))?.link).toBe('https://example.org/b');
  });
  it('still uses the table as made here when the link is as it was written', async () => {
    const files = await ownDocx((t) => { t.rows[0][0] = { runs: [{ text: 'cell', link: 'https://example.org/a' }] }; });
    const { doc } = await readDocx(zipSync(files));
    expect(drawnTableOf(doc).rows[0][0].runs.find((r) => r.text.includes('cell'))?.link).toBe('https://example.org/a');
  });
});

// ---------------------------------------------------------------- RTF

describe('RTF reader ▸ \\page in a cell or a note splits its paragraph', () => {
  it('starts a paragraph of its own for the text after \\page in a table cell', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\trowd\\cellx3000\\pard\\intbl Before\\page After\\cell\\row}'));
    const table = Object.values(doc.objects).find((o) => o.kind === 'table');
    const cell = table?.kind === 'table' ? table.table.rows[0][0] : undefined;
    expect(rt.plainText(cell?.runs ?? [])).toBe('Before\nAfter');
    expect(doc.pageBreaks ?? 0).toBe(0);
  });
  it('starts a paragraph of its own for the text after \\page in a footnote', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1 Body{\\footnote\\pard Before\\page After}\\par}'));
    const note = Object.values(doc.objects).find((o) => o.kind === 'note');
    expect(note?.kind === 'note' ? rt.plainText(note.runs).trim() : '').toBe('Before\nAfter');
  });
});

describe('RTF and DOCX readers ▸ very many bookmarks in one paragraph are read in linear time', () => {
  it('reads RTF bookmarks in time that grows with their number', async () => {
    const read = (n: number) => readRtf(rtfBytes('{\\rtf1 ' + Array.from({ length: n }, (_, i) => `{\\*\\bkmkstart m${i}}`).join('') + 'text\\par}'));
    expect(await growth(read, 8000)).toBeLessThan(LINEAR_LIMIT);
    expect(read(500).doc.paras[0].marks?.length).toBe(500);
  }, 120000);
  it('reads Word bookmarks in time that grows with their number', async () => {
    const base = await ownDocx(() => {});
    const read = async (n: number) => {
      const files = { ...base };
      let xml = partOf(files, 'word/document.xml');
      const body = xml.indexOf('<w:body>') + '<w:body>'.length;
      const marks = Array.from({ length: n }, (_, i) => `<w:bookmarkStart w:id="${i + 10}" w:name="m${i}"/><w:bookmarkEnd w:id="${i + 10}"/>`).join('');
      xml = xml.slice(0, body) + `<w:p>${marks}<w:r><w:t>text</w:t></w:r></w:p>` + xml.slice(body);
      files['word/document.xml'] = strToU8(xml);
      return (await readDocx(zipSync(files))).doc;
    };
    expect(await growth(read, 6000)).toBeLessThan(LINEAR_LIMIT);
    expect((await read(500)).paras[0].marks?.length).toBe(500);
  }, 120000);
});

// ---------------------------------------------------------------- PowerPoint

describe('PowerPoint writer ▸ a picture that cannot be written leaves no animation target and no group slot', () => {
  const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"/>').toString('base64')}`;
  const png = `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`;
  const opts: PptxOptions = {
    async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: { x1: b.x1 - 1, y1: b.y1 - 1, x2: b.x2 + 1, y2: b.y2 + 1 } } : null; },
    // (the SVG picture cannot be drawn; the PNG one needs no drawing)
    async svgToPng() { throw new Error('cannot draw'); },
  };
  async function saved(make: (d: Doc) => void, anims: (ids: number[]) => Anim[]): Promise<Record<string, Uint8Array>> {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    deck.addSlide('blank');
    host.edit('make', () => make(host));
    const ids = [...host.shapes.keys()];
    const data: DeckData = { size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: deck.docOf(i), notes: s.notes, ...(i === 1 ? { anims: anims(ids) } : {}) })) };
    return unzipSync(await writePptx(data, opts));
  }
  const pic = (src: string, x: number, extra: Partial<Shape> = {}) => ({ kind: 'picture', x1: x, y1: 100, x2: x + 80, y2: 160, src, px: { w: 40, h: 30 }, ...extra }) as Omit<Shape, 'id'>;

  it('writes no animation aimed at the missing shape', async () => {
    const files = await saved((d) => { d.addShape(pic(svg, 100)); }, (ids) => [{ target: { kind: 'shape', id: ids[0] }, effect: 'fade', start: 'click', dur: 0.5, delay: 0 } as Anim]);
    const xml = partOf(files, 'ppt/slides/slide2.xml');
    expect(xml).not.toContain('<p:pic>');
    expect(xml).not.toContain('<p:spTgt');
    expect(readPptx(zipSync(files)).slides[1].anims ?? []).toEqual([]);
  });
  it('leaves no group round a lone picture when the other one of its group is not written', async () => {
    const files = await saved((d) => { d.addShape(pic(svg, 100, { grp: 5 })); d.addShape(pic(png, 300, { grp: 5 })); }, () => []);
    const xml = partOf(files, 'ppt/slides/slide2.xml');
    expect(xml.match(/<p:pic>/g)?.length).toBe(1);
    expect(xml).not.toContain('<p:grpSp>');
  });
});

// ---------------------------------------------------------------- ODT reader

/** A text document (ODF 1.3 Part 3) with `body` as its text, and any further files. */
const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:dc="http://purl.org/dc/elements/1.1/"';
function odt(body: string, extra: [string, string][] = []): Uint8Array {
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:automatic-styles/><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  return zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(content), true], ...extra.map(([k, v]): [string, Uint8Array, boolean] => [k, strToU8(v), false])]);
}
const nest = (levels: number, inner: string) => '<text:section>'.repeat(levels) + inner + '</text:section>'.repeat(levels);

describe('ODT reader ▸ a bookmark inside a table cell is found by a link', () => {
  it('puts it at the table\'s paragraph', () => {
    const body = '<text:p>Lead</text:p><table:table table:name="T"><table:table-column/><table:table-row><table:table-cell><text:p><text:bookmark text:name="incell"/>A</text:p></table:table-cell></table:table-row></table:table><text:p>After</text:p>';
    const { doc } = readOdt(odt(body));
    expect(bookmarkPara(doc, 'incell')).toBe(1);
  });
});

describe('ODT reader ▸ very many bookmarks in one paragraph are read in linear time', () => {
  it('reads bookmarks in time that grows with their number', async () => {
    const read = (n: number) => readOdt(odt(`<text:p>${Array.from({ length: n }, (_, i) => `<text:bookmark text:name="m${i}"/>`).join('')}text</text:p>`));
    expect(await growth(read, 8000)).toBeLessThan(LINEAR_LIMIT);
    expect(read(500).doc.paras[0].marks?.length).toBe(500);
  }, 120000);
  it('keeps a name met twice once', () => {
    expect(readOdt(odt('<text:p><text:bookmark text:name="a"/><text:bookmark-start text:name="b"/><text:bookmark text:name="a"/>x</text:p>')).doc.paras[0].marks).toEqual(['a', 'b']);
  });
});

describe('ODT reader ▸ a damaged meta.xml costs the title, not the document', () => {
  it.each(['<office:document-meta ' + NS + '><!-- never closed', '<!DOCTYPE m [<!ENTITY e "x">]><office:document-meta ' + NS + '><office:meta><dc:title>&e;</dc:title></office:meta></office:document-meta>'])('opens the text with %#', (meta) => {
    const { doc } = readOdt(odt('<text:p>Body text</text:p>', [['meta.xml', meta]]));
    expect(rt.plainText(doc.runs)).toBe('Body text');
  });
  it('still reads the title of a good one', () => {
    const meta = `<?xml version="1.0"?><office:document-meta ${NS}><office:meta><dc:title>Example Report</dc:title></office:meta></office:document-meta>`;
    expect(readOdt(odt('<text:p>Body text</text:p>', [['meta.xml', meta]])).doc.props?.title).toBe('Example Report');
  });
});

describe('ODT reader ▸ paragraphs read flat past the depth limit keep their links, line breaks and tabs', () => {
  const para = '<text:p>before <text:a xlink:href="https://example.org/" xlink:type="simple">link</text:a><text:line-break/>after<text:tab/>tabbed</text:p>';
  it('reads a paragraph 70 sections down with its link, its line break and its tab', () => {
    const { doc } = readOdt(odt(nest(70, para)));
    expect(rt.plainText(doc.runs)).toBe('before link\nafter\ttabbed');
    expect(doc.runs.find((r) => r.text === 'link')?.link).toBe('https://example.org/');
  });
  it('does not read a note\'s or annotation\'s text into the body', () => {
    const note = '<text:note text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p>Footnote words</text:p></text:note-body></text:note>';
    const { doc } = readOdt(odt(nest(70, `<text:p>Body words${note}</text:p>`)));
    expect(rt.plainText(doc.runs)).not.toContain('Footnote words');
    expect(rt.plainText(doc.runs)).toContain('Body words');
  });
  it('and spans nested past the limit in a paragraph do not take a note\'s text either', () => {
    const note = '<text:note text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p>Footnote words</text:p></text:note-body></text:note>';
    const spans = '<text:span>'.repeat(70) + `deep text${note}` + '</text:span>'.repeat(70);
    const { doc } = readOdt(odt(`<text:p>${spans}</text:p>`));
    expect(rt.plainText(doc.runs)).toContain('deep text');
    expect(rt.plainText(doc.runs)).not.toContain('Footnote words');
  });
});

describe('ODT reader ▸ a table at the depth limit is read as a table', () => {
  const table = '<table:table table:name="T"><table:table-column/><table:table-row><table:table-cell><text:p>Cell text</text:p></table:table-cell></table:table-row></table:table>';
  const tableIn = (d: DocText) => Object.values(d.objects).find((o) => o.kind === 'table');
  it.each([62, 63, 64, 65, 66, 70])('keeps a table %i sections down as a table with its text in its cell, not in the body', (levels) => {
    const { doc, warnings } = readOdt(odt(`<text:p>Lead</text:p>${nest(levels, table)}`));
    const t = tableIn(doc);
    expect(t?.kind === 'table' ? rt.plainText(t.table.rows[0][0].runs) : undefined).toBe('Cell text');
    expect(rt.plainText(doc.runs).replace(/￼/g, '')).not.toContain('Cell text');
    if (levels >= 64) expect(warnings.some((w) => /nested more than 64/.test(w))).toBe(true);
  });
});

// ---------------------------------------------------------------- .doc reader

describe('.doc reader ▸ a damaged footnote end does not run into the header story', () => {
  it('reads a note whose last end offset points past the footnote story as only its own text', () => {
    const stories = ['\x03', '\x04', '', '\x03', '\x04', '', '', 'Example Lab header words\r', '', '', '', ''];
    const good = makeDoc([{ text: 'Body\x02 text.\r' }], [{ at: 4, text: 'Note' }], undefined, {}, [], [], stories);
    const streams = cfbStreams(good);
    const table = new Uint8Array(streams.get('1Table')!);
    // PlcfFndTxt for one note of 4 characters: starts 0, ends 7 (its mark, a space, the text and its paragraph mark), then one more
    const find = (b: Uint8Array, pat: number[]) => { for (let i = 0; i + pat.length <= b.length; i++) if (pat.every((v, k) => b[i + k] === v)) return i; return -1; };
    const at = find(table, [0, 0, 0, 0, 7, 0, 0, 0, 8, 0, 0, 0]);
    expect(at).toBeGreaterThan(0);
    table[at + 4] = 60;
    const damaged = writeCfb([['WordDocument', streams.get('WordDocument')!], ['1Table', table]]);
    const { doc } = readDoc(damaged);
    const note = Object.values(doc.objects).find((o) => o.kind === 'note');
    expect(note?.kind === 'note' ? rt.plainText(note.runs).trim() : undefined).toBe('Note');
  });
});

// ---------------------------------------------------------------- paragraphs

describe('Paragraphs ▸ a numbered line of its own never joins the line above', () => {
  const a: ParaStyle = { list: 'number' };
  const b: ParaStyle = { list: 'number', soft: true };
  it('is not a continuation, so its number is kept in a file', () => {
    expect(continuesLine(a, b)).toBe(false);
    expect(lineGroups([a, b])).toEqual([[0], [1]]);
  });
  it('still joins a line that goes on in its item', () => {
    expect(continuesLine(a, { list: 'number', soft: true, cont: true })).toBe(true);
    expect(continuesLine({}, { soft: true })).toBe(true);
  });
  it('writes two numbered paragraphs in a Word file, and reads them back numbered 1 and 2', async () => {
    const d = docOf([{ text: 'First', ps: { list: 'number' } }, { text: 'Second', ps: { list: 'number', soft: true } }]);
    const bytes = await writeDocx(d, deps);
    expect((partOf(unzipSync(bytes), 'word/document.xml').match(/<w:numPr>/g) ?? []).length).toBe(2);
    expect(listInfo((await readDocx(bytes)).doc.paras).map((x) => x.n)).toEqual([1, 2]);
  });
});

// ================================================================ the second round of fixes

// ---------------------------------------------------------------- SI snapshot names

describe('SI snapshot ▸ a project file with another case of the extension has its own snapshot name', () => {
  const nameOf = (file: string) => {
    const p = { file, title: 'Example Project' } as unknown as SiProject;
    setSnapshotFolder(p, new MemoryFolder('Projects'));
    return snapshotNameOf(p);
  };
  it('leaves Run.chemsi plain and marks Run.CHEMSI and Run.Chemsi, so the three differ', () => {
    const names = [nameOf('/p/Run.chemsi'), nameOf('/p/Run.CHEMSI'), nameOf('/p/Run.Chemsi')];
    expect(names[0]).toBe('Run (Snapshot).docx');
    expect(names[1]).toMatch(/^Run [0-9a-z]{6} \(Snapshot\)\.docx$/);
    expect(names[2]).toMatch(/^Run [0-9a-z]{6} \(Snapshot\)\.docx$/);
    expect(new Set(names).size).toBe(3);
  });
  it('names the same file the same way each time', () => {
    expect(nameOf('/p/Run.CHEMSI')).toBe(nameOf('/p/Run.CHEMSI'));
  });
});

// ---------------------------------------------------------------- Open: the readers say it themselves

describe('Open ▸ the file readers themselves say a file has a password', () => {
  const encrypted = writeCfb([['EncryptionInfo', new Uint8Array(8)], ['EncryptedPackage', new Uint8Array(16)]]);
  const sheetDeps = { async settled() {} } as never;
  it.each(['Table.csv', 'Table.tsv', 'Set.sdf', 'Template.xltx', 'Old.xls'])('readSheetFile says so for %s', async (name) => {
    await expect(readSheetFile(encrypted, name, sheetDeps)).rejects.toThrow(PASSWORD_NOTE);
  });
  it.each(['Letter.rtf', 'Old.doc', 'Letter.docx', 'Letter.txt'])('readDocumentFile says so for %s', async (name) => {
    await expect(readDocumentFile(encrypted, name)).rejects.toThrow(PASSWORD_NOTE);
  });
  // an old Word file and an old Excel file saved with a password (not Open XML ones): their readers say so, in their own words
  it('an old .doc with its encrypted flag set is said to have a password', async () => {
    const good = cfbStreams(makeDoc([{ text: 'Body text.\r' }]));
    const wd = new Uint8Array(good.get('WordDocument')!);
    wd[0x0b] |= 0x01;
    const bytes = writeCfb([['WordDocument', wd], ['1Table', good.get('1Table')!]]);
    await expect(readDocumentFile(bytes, 'Old.doc')).rejects.toThrow(/protected with a password/);
  });
  it('an old .xls with a FILEPASS record is said to have a password', async () => {
    const rec = (id: number, d: number[]) => [id & 255, id >> 8, d.length & 255, d.length >> 8, ...d];
    const book = new Uint8Array([...rec(0x0809, [0, 6, 5, 0, ...new Array(12).fill(0)]), ...rec(0x002f, [1, 0, 1, 0, 1, 0]), ...rec(0x000a, [])]);
    await expect(readSheetFile(writeCfb([['Workbook', book]]), 'Old.xls', sheetDeps)).rejects.toThrow(/protected with a password/);
  });
});

// ---------------------------------------------------------------- HTML paste

describe('HTML paste ▸ a list right after another list begins again', () => {
  const markers = (html: string) => listInfo(htmlToRich(html)!.paras).map((x) => x.marker);
  it('numbers two plain lists in a row 1, 2 and 1, 2', () => {
    expect(markers('<ol><li>A</li><li>B</li></ol><ol><li>C</li><li>D</li></ol>')).toEqual(['1.', '2.', '1.', '2.']);
  });
  it('numbers a second list that starts at the number the first ended at, from there', () => {
    expect(markers('<ol><li value="3">A</li></ol><ol><li value="3">B</li></ol>')).toEqual(['3.', '3.']);
    expect(markers('<ol start="3"><li>A</li><li>B</li></ol><ol start="3"><li>C</li><li>D</li></ol>')).toEqual(['3.', '4.', '3.', '4.']);
  });
  it('does not mark an item that only goes on (3 then 4) as a restart, nor the first list inside an item', () => {
    const got = htmlToRich('<ol><li value="3">A</li><li value="4">B</li><li>C</li></ol>')!;
    expect(got.paras.map((p) => p.restart)).toEqual([undefined, undefined, undefined]);
    expect(listInfo(got.paras).map((x) => x.marker)).toEqual(['3.', '4.', '5.']);
    const nested = htmlToRich('<ol><li>A<ol><li>x</li><li>y</li></ol></li><li>B</li></ol>')!;
    expect(nested.paras.map((p) => p.restart)).toEqual([undefined, undefined, undefined, undefined]);
    expect(listInfo(nested.paras).map((x) => x.marker)).toEqual(['1.', 'a.', 'b.', '2.']);
  });
  it('still counts one list on through its items', () => {
    expect(markers('<ol><li>A</li><li>B</li><li>C</li></ol>')).toEqual(['1.', '2.', '3.']);
  });
});

describe('HTML paste ▸ lists nested deeper than a list has levels, and a page nested thousands deep, still paste', () => {
  it('puts a list nested 12 deep at the deepest level, 8', () => {
    const got = htmlToRich('<ol>'.repeat(12) + '<li>x</li>' + '</ol>'.repeat(12));
    expect(got!.paras.at(-1)!.level).toBe(8);
  });
  it('reads a page nested 2,500 tags deep as text instead of stopping the paste', () => {
    const got = htmlToRich('<div>'.repeat(2500) + 'deep <b>words</b>' + '</div>'.repeat(2500) + '<p>after</p>');
    expect(got).not.toBeNull();
    expect(rt.plainText(got!.runs)).toContain('deep');
    expect(rt.plainText(got!.runs)).toContain('after');
  }, 60000);
});

describe('DOCX reader ▸ a list level past 8 in the numbering is left out', () => {
  it('reads a document whose numbering has a level numbered 4294967295 as it reads one without', async () => {
    const d = docOf([{ text: 'One', ps: { list: 'number' } }, { text: 'Two', ps: { list: 'number' } }]);
    const files = unzipSync(await writeDocx(d, deps));
    const numbering = partOf(files, 'word/numbering.xml');
    const lvl = '<w:lvl w:ilvl="4294967295"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl>';
    files['word/numbering.xml'] = strToU8(numbering.replace('<w:lvl ', lvl + '<w:lvl '));
    const t0 = performance.now();
    const { doc } = await readDocx(zipSync(files));
    expect(performance.now() - t0).toBeLessThan(20000);
    expect(listInfo(doc.paras).map((x) => x.marker)).toEqual(['1.', '2.']);
  }, 60000);
});

// ---------------------------------------------------------------- table paragraphs: bookmarks, index entries

describe('RTF writer ▸ a bookmark on a table\'s paragraph is written', () => {
  const table: TableData = { cols: [60], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }]] };
  it('writes the body table\'s bookmark just before the table and finds it again', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...N, text: 'Lead\n' }, objectRun(1, N), { ...N, text: '\nAfter' }], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { marks: ['tbl'] } as never), paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'table', table } } };
    const bytes = await writeRtf(t, {});
    expect(Buffer.from(bytes).toString('latin1')).toMatch(/\{\\\*\\bkmkstart tbl\}\{\\\*\\bkmkend tbl\}\\trowd/);
    expect(bookmarkPara(readRtf(bytes).doc, 'tbl')).toBe(1);
  });
  it('writes a footer table\'s bookmark too', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const body = { runs: [objectRun(1, N)], paras: [paraFromStyle(d.styles.Normal, { marks: ['ftbl'] } as never)] };
    const t: DocText = { ...d, runs: [{ ...N, text: 'Body' }], paras: [paraFromStyle(d.styles.Normal, {})], hf: { ...d.hf, bodies: { footer: body } }, objects: { 1: { kind: 'table', table } } };
    const rtf = Buffer.from(await writeRtf(t, {})).toString('latin1');
    expect(rtf).toMatch(/\{\\\*\\bkmkstart ftbl\}\{\\\*\\bkmkend ftbl\}/);
  });
});

describe('DOCX writer ▸ a table\'s paragraph writes its bookmarks once', () => {
  const table: TableData = { cols: [60], head: 0, lines: 'grid', rows: [[{ runs: [{ ...objectRun(2, runStyleOf(newDocument().styles.Normal)) }] }]] };
  const make = (marks: string[], xe?: { main: string }[]): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    return { ...d, runs: [{ ...N, text: 'Lead\n' }, objectRun(1, N), { ...N, text: '\nAfter' }], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { marks, ...(xe ? { xe } : {}) } as never), paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'table', table }, 2: { kind: 'form', type: 'text', name: 'Fld1', value: 'v' } } };
  };
  it('writes a name met twice once, and leaves out the name a form field in its cells writes itself', async () => {
    const xml = partOf(unzipSync(await writeDocx(make(['keep', 'keep', 'Fld1']), deps)), 'word/document.xml');
    expect(xml.match(/w:name="keep"/g)?.length).toBe(1);
    expect(xml.match(/w:name="Fld1"/g)?.length).toBe(1);
  });
});

// ---------------------------------------------------------------- NUMPAGES

describe('DOCX writer ▸ NUMPAGES in a header\'s or footer\'s table cell is saved with the page count', () => {
  it('shows the laid-out count as the saved result of a field in a footer table\'s cell', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [80], head: 0, lines: 'grid', rows: [[{ runs: [{ ...N, text: 'Pages ' }, objectRun(2, N)] }]] };
    const body = { runs: [objectRun(1, N)], paras: [paraFromStyle(d.styles.Normal, {})] };
    const t: DocText = { ...d, runs: [{ ...N, text: 'Body' }], paras: [paraFromStyle(d.styles.Normal, {})], hf: { ...d.hf, bodies: { footer: body } }, objects: { 1: { kind: 'table', table }, 2: { kind: 'field', code: 'numpages' } } };
    const files = unzipSync(await writeDocx(t, { ...deps, pageCount: () => 7 }));
    const footer = Object.keys(files).filter((k) => /^word\/footer\d*\.xml$/.test(k)).map((k) => partOf(files, k)).join('');
    expect(footer).toMatch(/NUMPAGES[\s\S]*?<w:t[^>]*>7<\/w:t>/);
  });
  it('shows 1, not NaN, when the count is not a number', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const body = { runs: [objectRun(1, N)], paras: [paraFromStyle(d.styles.Normal, {})] };
    const t: DocText = { ...d, runs: [{ ...N, text: 'Body' }], paras: [paraFromStyle(d.styles.Normal, {})], hf: { ...d.hf, bodies: { footer: body } }, objects: { 1: { kind: 'field', code: 'numpages' } } };
    const files = unzipSync(await writeDocx(t, { ...deps, pageCount: () => NaN }));
    const footer = Object.keys(files).filter((k) => /^word\/footer\d*\.xml$/.test(k)).map((k) => partOf(files, k)).join('');
    expect(footer).not.toContain('NaN');
  });
});

describe('RTF and ODT writers ▸ NUMPAGES is saved with the laid-out page count', () => {
  const doc = (): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const foot = { runs: [objectRun(2, N)], paras: [paraFromStyle(d.styles.Normal, {})] };
    return { ...d, runs: [{ ...N, text: 'Body of ' }, objectRun(1, N)], paras: [paraFromStyle(d.styles.Normal, {})], hf: { ...d.hf, bodies: { footer: foot } }, objects: { 1: { kind: 'field', code: 'numpages' }, 2: { kind: 'field', code: 'numpages' } } };
  };
  it('writes 7 as the result of NUMPAGES in the body and the footer of an RTF file', async () => {
    const rtf = Buffer.from(await writeDocumentFile(doc(), 'x.rtf', { ...deps, pageCount: () => 7 })).toString('latin1');
    const results = [...rtf.matchAll(/NUMPAGES[\s\S]*?\\fldrslt\{[^}]*?(\d+)\}/g)].map((m) => m[1]);
    expect(results.length).toBeGreaterThanOrEqual(2);
    expect(results.every((r) => r === '7')).toBe(true);
  });
  it('writes 7 as the text of the page count in the body and the footer of an ODT file', async () => {
    const files = unzipSync(await writeDocumentFile(doc(), 'x.odt', { ...deps, pageCount: () => 7 }));
    const all = partOf(files, 'content.xml') + partOf(files, 'styles.xml');
    const counts = [...all.matchAll(/<text:page-count[^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(counts.length).toBeGreaterThanOrEqual(2);
    expect(counts.every((c) => c === '7')).toBe(true);
  });
});

// ---------------------------------------------------------------- links edited in PowerPoint and Word

describe('PowerPoint reader ▸ a link address changed in PowerPoint in a table cell is read', () => {
  const opts2: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
  async function saved(): Promise<Record<string, Uint8Array>> {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    const table: TableData = { cols: [120], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'cell', link: 'https://example.org/a' }] }]] };
    deck.addSlide('blank');
    host.edit('make', () => { host.addShape({ kind: 'table', x1: 100, y1: 100, x2: 220, y2: 130, table } as Omit<Shape, 'id'>); });
    const data: DeckData = { size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: deck.docOf(i), notes: s.notes })) };
    return unzipSync(await writePptx(data, opts2));
  }
  const cellLink = (files: Record<string, Uint8Array>) => {
    const back = readPptx(zipSync(files));
    const shape = back.slides.flatMap((s) => s.contents.shapes).find((x) => x.kind === 'table');
    return shape?.table?.rows[0][0].runs.find((r) => r.text.includes('cell'))?.link;
  };
  const relsName = (files: Record<string, Uint8Array>) => Object.keys(files).find((k) => /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/.test(k) && partOf(files, k).includes('example.org/a'))!;
  it('reads the new address, not the one the saved table kept', async () => {
    const files = await saved();
    const name = relsName(files);
    expect(name).toBeTruthy();
    files[name] = strToU8(partOf(files, name).replace('https://example.org/a', 'https://example.org/b'));
    expect(cellLink(files)).toBe('https://example.org/b');
  });
  it('keeps the table as made here when the link is as it was written', async () => {
    expect(cellLink(await saved())).toBe('https://example.org/a');
  });
  it('compares a print stored before links were counted without them', async () => {
    const files = await saved();
    const tag = Object.keys(files).find((k) => /^ppt\/tags\/.*\.xml$/.test(k) && partOf(files, k).includes('&quot;pt&quot;') || /^ppt\/tags\/.*\.xml$/.test(k) && partOf(files, k).includes('"pt"'));
    expect(tag).toBeTruthy();
    files[tag!] = strToU8(partOf(files, tag!).replace(/((?:&quot;|")pt(?:&quot;|"):(?:&quot;|"))L/, '$1'));
    expect(partOf(files, tag!)).not.toMatch(/pt(?:&quot;|"):(?:&quot;|")L/);
    expect(cellLink(files)).toBe('https://example.org/a');
  });
});

describe('DOCX reader ▸ a link address changed in Word in a drawn table\'s title or notes is read', () => {
  const withLinks = (t: TableData) => {
    t.title = [{ text: 'Table 1. ' }, { text: 'Results', link: 'https://example.org/a' }];
    t.notes = [{ text: 'Note ' }, { text: 'here', link: 'https://example.org/n' }];
  };
  const linkOf = (runs: TextRun[] | undefined, text: string) => runs?.find((r) => r.text.includes(text))?.link;
  it('reads the new address in the title line', async () => {
    const files = await ownDocx(withLinks);
    const rels = partOf(files, 'word/_rels/document.xml.rels');
    files['word/_rels/document.xml.rels'] = strToU8(rels.replace('https://example.org/a', 'https://example.org/b'));
    const { doc } = await readDocx(zipSync(files));
    expect(linkOf(drawnTableOf(doc).title, 'Results')).toBe('https://example.org/b');
  });
  it('reads the new address in the notes line', async () => {
    const files = await ownDocx(withLinks);
    const rels = partOf(files, 'word/_rels/document.xml.rels');
    files['word/_rels/document.xml.rels'] = strToU8(rels.replace('https://example.org/n', 'https://example.org/m'));
    const { doc } = await readDocx(zipSync(files));
    const table = drawnTableOf(doc);
    expect(linkOf(table.notes, 'here')).toBe('https://example.org/m');
    expect(rt.plainText(table.notes ?? [])).toBe('Note here');
    // (and the notes are the table's, not a paragraph after it)
    expect(rt.plainText(doc.runs)).not.toContain('Note here');
  });
  it('keeps the title and notes as made here when their links are as written', async () => {
    const { doc } = await readDocx(zipSync(await ownDocx(withLinks)));
    const table = drawnTableOf(doc);
    expect(linkOf(table.title, 'Results')).toBe('https://example.org/a');
    expect(linkOf(table.notes, 'here')).toBe('https://example.org/n');
  });
});

// ---------------------------------------------------------------- RTF

describe('RTF reader ▸ \\column and \\sect in a cell or a note split its paragraph', () => {
  const cellOf = (src: string) => {
    const { doc } = readRtf(rtfBytes(src));
    const table = Object.values(doc.objects).find((o) => o.kind === 'table');
    return table?.kind === 'table' ? rt.plainText(table.table.rows[0][0].runs) : undefined;
  };
  it.each(['column', 'sect', 'page'])('starts a paragraph of its own for the text after \\%s in a table cell', (word) => {
    expect(cellOf(`{\\rtf1\\trowd\\cellx3000\\pard\\intbl Before\\${word} After\\cell\\row}`)).toBe('Before\nAfter');
  });
  it.each(['column', 'sect'])('starts a paragraph of its own for the text after \\%s in a footnote', (word) => {
    const { doc } = readRtf(rtfBytes(`{\\rtf1 Body{\\footnote\\pard Before\\${word} After}\\par}`));
    const note = Object.values(doc.objects).find((o) => o.kind === 'note');
    expect(note?.kind === 'note' ? rt.plainText(note.runs).trim() : '').toBe('Before\nAfter');
  });
  it('keeps a section break in the body a section break', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1 One\\sect Two\\par}'));
    expect(rt.plainText(doc.runs)).toBe('One\nTwo');
    expect(doc.paras.some((p) => p?.section)).toBe(true);
  });
});

// ---------------------------------------------------------------- PowerPoint writer

describe('PowerPoint writer ▸ a picture that cannot be written leaves no link relationship, no taken placeholder and no wider group', () => {
  const opts3: PptxOptions = { async picture() { return null; }, async svgToPng() { throw new Error('cannot draw'); } };
  const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"/>').toString('base64')}`;
  const png = `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`;
  async function saved(make: (d: Doc) => void): Promise<Record<string, Uint8Array>> {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    deck.addSlide('blank');
    host.edit('make', () => make(host));
    const data: DeckData = { size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: deck.docOf(i), notes: s.notes })) };
    return unzipSync(await writePptx(data, opts3));
  }
  const pic = (src: string, x: number, extra: Partial<Shape> = {}) => ({ kind: 'picture', x1: x, y1: 100, x2: x + 80, y2: 160, src, px: { w: 40, h: 30 }, ...extra }) as Omit<Shape, 'id'>;
  it('writes no relationship for the link of a picture that is not written', async () => {
    const files = await saved((d) => { d.addShape(pic(svg, 100, { link: 'https://example.org/lost' })); });
    expect(Object.keys(files).filter((k) => k.endsWith('.rels')).map((k) => partOf(files, k)).join('')).not.toContain('example.org/lost');
  });
  it('still writes the link of a picture that is written', async () => {
    const files = await saved((d) => { d.addShape(pic(png, 100, { link: 'https://example.org/kept' })); });
    expect(Object.keys(files).filter((k) => k.endsWith('.rels')).map((k) => partOf(files, k)).join('')).toContain('example.org/kept');
  });
  it('sizes the group round the pictures written, not the one left out', async () => {
    const files = await saved((d) => { d.addShape(pic(svg, 0, { grp: 5 })); d.addShape(pic(png, 300, { grp: 5 })); d.addShape(pic(png, 400, { grp: 5 })); });
    const xml = partOf(files, 'ppt/slides/slide2.xml');
    expect(xml.match(/<p:pic>/g)?.length).toBe(2);
    const group = /<p:grpSp>[\s\S]*?<a:off x="(\d+)" y="\d+"\/><a:ext cx="(\d+)" cy="\d+"\/>/.exec(xml);
    expect(group).not.toBeNull();
    // the group starts at the left of the first picture written (300 points), not at the one left out (0)
    expect(Number(group![1])).toBeGreaterThan(300 * 12700 * 0.5);
  });
});

// ---------------------------------------------------------------- bookmarks: lookups, text boxes and notes

describe('Bookmarks ▸ finding many links\' places in a long document is linear', () => {
  it('looks up a bookmark on each paragraph in time that grows with the paragraphs', async () => {
    const make = (n: number): DocText => {
      const d = newDocument();
      const N = runStyleOf(d.styles.Normal);
      return { ...d, runs: [{ ...N, text: Array.from({ length: n }, () => 'x').join('\n') }], paras: Array.from({ length: n }, (_, i) => paraFromStyle(d.styles.Normal, { marks: [`m${i}`] } as never)) };
    };
    const lookups = (n: number) => { const t = make(n); let sum = 0; for (let i = 0; i < n; i++) sum += bookmarkPara(t, `M${i}`); return sum; };
    expect(await growth(lookups, 4000)).toBeLessThan(LINEAR_LIMIT);
    const t = make(50);
    expect(bookmarkPara(t, 'm7')).toBe(7);
    expect(bookmarkPara(t, 'missing')).toBe(-1);
  }, 120000);
});

// (loaded when the test runs, so a build without the module fails these tests alone)
const ADD_UNIQUE = '../src/io/add-unique';
const addUniqueModule = (): Promise<{ addUnique(list: string[], name: string): void }> => import(/* @vite-ignore */ ADD_UNIQUE);

describe('Bookmarks ▸ a name added to a list of names is added once, whatever else was done to the list', () => {
  it('does not add a name a list holds, though the list was changed under its record', async () => {
    const { addUnique } = await addUniqueModule();
    const list = ['a'];
    addUnique(list, 'b');
    list[1] = 'c';
    addUnique(list, 'c');
    expect(list).toEqual(['a', 'c']);
    list.length = 0;
    addUnique(list, 'b');
    expect(list).toEqual(['b']);
  });
  it('adds many names without scanning the list for each', async () => {
    const { addUnique } = await addUniqueModule();
    const run = (n: number) => { const list: string[] = []; for (let i = 0; i < n; i++) addUnique(list, `m${i % (n / 2)}`); return list.length; };
    expect(await growth(run, 20000)).toBeLessThan(LINEAR_LIMIT);
    expect(run(100)).toBe(50);
  });
});

describe('Bookmarks ▸ a link finds a bookmark in a text box or a note', () => {
  it('finds one in an ODT text box at the paragraph the box is in', () => {
    const body = '<text:p>Lead</text:p><text:p>Anchor<draw:frame draw:name="B" text:anchor-type="as-char"><draw:text-box><text:p><text:bookmark text:name="inbox"/>Box words</text:p></draw:text-box></draw:frame></text:p>';
    expect(bookmarkPara(readOdt(odt(body)).doc, 'inbox')).toBe(1);
  });
  it('finds one in an ODT footnote at the paragraph holding the note\'s mark', () => {
    const note = '<text:note text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p><text:bookmark text:name="innote"/>Note words</text:p></text:note-body></text:note>';
    expect(bookmarkPara(readOdt(odt(`<text:p>Lead</text:p><text:p>Anchor${note}</text:p>`)).doc, 'innote')).toBe(1);
  });
  it('finds one on a paragraph of a text box or a note in a document made here', () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...N, text: 'Lead\n' }, objectRun(1, N), { ...N, text: '\n' }, objectRun(2, N)], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'textbox', runs: [{ ...N, text: 'Box' }], paras: [paraFromStyle(d.styles.Normal, { marks: ['boxmark'] } as never)], w: 100, float: { wrap: 'inline' } as never }, 2: { kind: 'note', runs: [{ ...N, text: 'Note' }], paras: [paraFromStyle(d.styles.Normal, { marks: ['notemark'] } as never)] } } };
    expect(bookmarkPara(t, 'boxmark')).toBe(1);
    expect(bookmarkPara(t, 'notemark')).toBe(2);
  });
});

// ---------------------------------------------------------------- optional parts

describe('Optional parts ▸ a damaged properties, settings or styles part costs that part, not the file', () => {
  const unclosed = '<?xml version="1.0"?><root><!-- never closed';
  const entity = '<!DOCTYPE r [<!ENTITY e "x">]><root>&e;</root>';
  it.each([['docProps/core.xml', unclosed], ['docProps/app.xml', entity], ['word/settings.xml', unclosed]])('opens a Word file whose %s is damaged, with its text', async (part, damage) => {
    const files = unzipSync(await writeDocx(docOf([{ text: 'Body words' }]), deps));
    expect(files[part]).toBeTruthy();
    files[part] = strToU8(damage);
    const { doc, warnings } = await readDocx(zipSync(files));
    expect(rt.plainText(doc.runs)).toBe('Body words');
    expect(warnings.some((w) => /damaged/.test(w))).toBe(true);
  });
  it.each([[unclosed, true], [entity, true]])('opens an ODT file whose styles.xml is damaged (%#), with its text', (styles, said) => {
    const { doc, warnings } = readOdt(odt('<text:p>Body words</text:p>', [['styles.xml', styles as string]]));
    expect(rt.plainText(doc.runs)).toBe('Body words');
    expect(warnings.some((w) => /styles/.test(w))).toBe(said);
  });
  it.each([[unclosed, true], [entity, true]])('opens an ODS file whose styles.xml is damaged (%#), with its values', (styles, said) => {
    const content = `<?xml version="1.0"?><office:document-content ${NS}><office:body><office:spreadsheet><table:table table:name="S"><table:table-row><table:table-cell office:value-type="string"><text:p>hello</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`;
    const bytes = zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.spreadsheet'), false], ['content.xml', strToU8(content), true], ['styles.xml', strToU8(styles as string), true]]);
    const { book, warnings } = readOds(bytes);
    expect(book.sheets[0].cell(0, 0)?.input).toBe('hello');
    expect(warnings.some((w) => /styles/.test(w))).toBe(said);
  });
});

// ---------------------------------------------------------------- ODT reader: depth

describe('ODT reader ▸ a paragraph inside 63 or 64 sections, and text nested past the limit, keep their links, tabs and spaces', () => {
  const para = '<text:p>before <text:span><text:a xlink:href="https://example.org/" xlink:type="simple">link</text:a></text:span><text:tab/>tabbed</text:p>';
  it.each([62, 63, 64])('reads a paragraph %i sections down with its link inside a span, and its tab', (levels) => {
    const { doc } = readOdt(odt(nest(levels, para)));
    expect(rt.plainText(doc.runs)).toBe('before link\ttabbed');
    expect(doc.runs.find((r) => r.text === 'link')?.link).toBe('https://example.org/');
  });
  it('keeps the tabs, the spaces and the line breaks of spans nested 70 deep', () => {
    const spans = '<text:span>'.repeat(70) + 'a<text:tab/>b<text:s text:c="3"/>c<text:line-break/>d' + '</text:span>'.repeat(70);
    const { doc } = readOdt(odt(`<text:p>${spans}</text:p>`));
    expect(rt.plainText(doc.runs)).toBe('a\tb   c\nd');
  });
});

describe('ODT reader ▸ a drawing\'s shape past the depth limit is no body text, and a wrapper of another namespace is followed', () => {
  const shape = '<draw:custom-shape draw:name="S"><text:p>Shape words</text:p></draw:custom-shape><text:p>Body words</text:p>';
  it.each([2, 70])('leaves the text of a drawn shape out of the body %i sections down, as a shallow one is', (levels) => {
    const text = rt.plainText(readOdt(odt(nest(levels, shape))).doc.runs);
    expect(text).toContain('Body words');
    expect(text).not.toContain('Shape words');
  });
  it('reads a paragraph in an element of another namespace 70 sections down', () => {
    const wrapped = '<x:wrap xmlns:x="urn:example:other"><text:p>Wrapped words</text:p></x:wrap>';
    expect(rt.plainText(readOdt(odt(nest(70, wrapped))).doc.runs)).toContain('Wrapped words');
  });
});
