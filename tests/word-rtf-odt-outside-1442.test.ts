// @vitest-environment jsdom
//
// Word, RTF and OpenDocument follow-ups (coordinators batch 1442): repairs from the outside review. Every
// file is built here in code, as the specifications describe them, not made by any program.
import { describe, it, expect, vi } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { docMode } from './doc-mode-harness';
import { readDocx } from '../src/io/docx';
import { writeDocx, type DocxDeps } from '../src/io/docx-write';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import type { SheetObject } from '../src/sheet/sheet-objects';
import { cropSheetPictures, objectsPrinted, onPrintedPage, printSheet } from '../src/ui/sheet-print';
import { authorities, indexItems, markAuthority, setAuthority, toaItems } from '../src/document/index-toa';
import { DocLayouter } from '../src/document/doc-layout';
import { decideEverywhere, revText } from '../src/document/revisions';
import { newDocument, objectRun, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { markComment } from '../src/document/comments';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { compileSi } from '../src/si/compile-doc';
import type { ParaStyle, TextRun } from '../src/model';

const deps: DocxDeps = { async picture() { return null; } };
const del = revText({ kind: 'del', author: 'Researcher', date: '2026-12-16T10:00:00Z' });

/** A document of these runs (an object by its number) and objects. */
function docOf(parts: (string | number | TextRun)[], objects: Record<number, unknown>, paras?: ParaStyle[]): DocText {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  const runs = parts.map((x): TextRun => (typeof x === 'number' ? objectRun(x, N) : typeof x === 'string' ? { ...N, text: x } : { ...N, ...x }));
  const n = runs.map((r) => r.text).join('').split('\n').length;
  return { ...d, runs, paras: paras ?? Array.from({ length: n }, () => ({})), objects: objects as Record<number, DocObject> } as DocText;
}
const box = (more: object) => ({ kind: 'textbox', runs: [{ text: 'Box' }], w: 200, float: { x: 0, y: 0, wrap: 'square' }, ...more });
const cite = (long?: string, cat?: number) => ({ short: 'Example Act', ...(long ? { long } : {}), ...(cat ? { cat } : {}) });

describe('Mark Entry and Mark Citation from the ribbon or a key, in a text box or a note', () => {
  it.each([
    ['mark-entry', 'text box', 1, /toluene/],
    ['mark-citation', 'text box', 1, /Example Act/],
    ['mark-entry', 'note', 2, /xylene/],
    ['mark-citation', 'note', 2, /Example Act/],
  ] as const)('%s in a %s lists its paragraph\'s marks and removes them', async (cmd, _where, id, listed) => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    const { dm, f } = await docMode(docOf(['Text ', 1, 2], {
      1: box({ paras: [{ xe: [{ main: 'toluene' }], ta: [cite()] }] }),
      2: { kind: 'note', runs: [{ text: 'A note' }], paras: [{ xe: [{ main: 'xylene' }], ta: [cite()] }] },
    }) as never);
    f.editBox(id);
    dm.run(cmd);
    await Promise.resolve();
    expect(f.box).toBeTruthy();
    const dialog = [...document.querySelectorAll<HTMLDialogElement>('dialog.ask')].pop()!;
    expect(dialog.querySelector('[data-field="remove"] .info-icon')?.getAttribute('data-tip')).toMatch(listed);
    dialog.querySelector<HTMLFormElement>('form')!.requestSubmit();
    const left = () => { const o = f.t.objects[id] as { paras?: ParaStyle[] }; return (o.paras ?? []).flatMap((p) => (cmd === 'mark-entry' ? p.xe : p.ta) ?? []); };
    await vi.waitFor(() => expect(left()).toEqual([]));
  }, 60000);
});

describe('changing a citation first marked in a text box or a note', () => {
  it.each([
    ['a text box', { 1: box({ paras: [{ ta: [cite('Old form', 1)] }] }) }],
    ['a note', { 1: { kind: 'note', runs: [{ text: 'A note' }], paras: [{ ta: [cite('Old form', 1)] }] } }],
    ['a table in a text box', { 1: box({ runs: [{ text: '￼', obj: 2 }] }), 2: { kind: 'table', table: { cols: [100], rows: [[{ runs: [{ text: 'x' }], paras: [{ ta: [cite('Old form', 1)] }] }]] } } }],
  ])('changes its long form and category in %s', (_where, objects) => {
    const t = setAuthority(docOf(['Text ', 1], objects), 'example act', { long: 'New form', cat: 3 });
    expect(authorities(t).map((a) => [a.long, a.cat])).toEqual([['New form', 3]]);
  });
  it('keeps the change when the first mark is in a deleted note that is then accepted', () => {
    const d = docOf(['Text ', { text: '￼', obj: 1, rev: del }, ' more\nEnd'], { 1: { kind: 'note', runs: [{ text: 'A note' }], paras: [{ ta: [cite('Old form', 1)] }] } }, [{}, { ta: [cite()] }]);
    const t = decideEverywhere(setAuthority(d, 'Example Act', { long: 'New form', cat: 3 }), true);
    expect(authorities(t).map((a) => [a.long, a.cat])).toEqual([['New form', 3]]);
    // (and one marked anew takes its long form along when its only other mark is deleted)
    const anew = decideEverywhere(markAuthority({ ...d, paras: [{}, {}] }, 1, cite('New form', 2)).t, true);
    expect(authorities(anew).map((a) => [a.long, a.cat])).toEqual([['New form', 2]]);
  });
});

describe('the index and table of authorities of a document with tracked deletions', () => {
  const layouter = (mode: 'none' | 'all') => { const L = new DocLayouter({ measure: (s: string, z: number) => s.length * z * 0.5, drawingSize: () => ({ w: 10, h: 10 }) }); L.review = { mode }; return L; };
  const doc = () => docOf(['Text', { text: '￼', obj: 1, rev: del }, { text: '￼', obj: 2, rev: del }, ' more\n', 3, '\n', 4], {
    1: { kind: 'note', runs: [{ text: 'A note' }], paras: [{ xe: [{ main: 'xylene' }], ta: [cite('Example Act', 1)] }] },
    2: box({ paras: [{ xe: [{ main: 'toluene' }] }] }),
    3: { kind: 'index' }, 4: { kind: 'toa', cat: 0 },
  }, [{ xe: [{ main: 'benzene' }] }, {}, {}]);
  const shown = (mode: 'none' | 'all') => layouter(mode).layout(doc()).text.lines.flatMap((l) => l.pieces.map((g) => g.text)).join(' ');
  it('leave out what is marked in a deleted note or text box in No Markup, and list it in All Markup', () => {
    expect(shown('all')).toMatch(/xylene/);
    expect(shown('all')).toMatch(/toluene/);
    const none = shown('none');
    expect(none).toMatch(/benzene/);
    expect(none).not.toMatch(/xylene|toluene|Example Act/);
  });
  it('leave out the paragraphs a deletion takes away with their marks, as accepting it does', () => {
    const d = docOf(['One\n', { text: 'Two\nThree\nFour\n', rev: del }, 'Five'], {}, ['one', 'two', 'three', 'four', 'five'].map((main) => ({ xe: [{ main }] })));
    const list = (t: DocText, gone?: (r: TextRun) => boolean) => indexItems(t, () => '1', false, gone).map((i) => i.text);
    expect(list(d, (r) => !!r.rev)).toEqual(list(decideEverywhere(d, true)));
    expect(list(d, (r) => !!r.rev)).not.toContain('three');
    expect(list(d)).toContain('three');
  });
});

describe('an index entry in an endnote', () => {
  const noted = () => docOf(['First', 1, 2, '\n', 'x\n'.repeat(120), 3, '\n', 4], {
    1: { kind: 'note', end: true, runs: [{ text: 'An endnote' }], paras: [{ xe: [{ main: 'xylene' }], ta: [cite('Example Act', 1)] }] },
    2: { kind: 'note', runs: [{ text: 'A footnote' }], paras: [{ xe: [{ main: 'toluene' }] }] },
    3: { kind: 'index' }, 4: { kind: 'toa', cat: 0 },
  });
  it('has the page the endnote is on, after the text; a footnote\'s has its reference\'s page', () => {
    const t = noted();
    const L = new DocLayouter({ measure: (s: string, z: number) => s.length * z * 0.5, drawingSize: () => ({ w: 10, h: 10 }) });
    const lay = L.layout(t);
    const end = lay.pages[lay.notes.get(1)!.page].number;
    expect(Number(end)).toBeGreaterThan(1);
    const lines = lay.text.lines.map((l) => l.pieces.map((g) => g.text).join('').replaceAll('\uFFFC', ''));
    expect(lines).toContain(`xylene, ${end}`);
    expect(lines).toContain('toluene, 1');
    expect(lines.find((l) => l.startsWith('Example Act'))?.endsWith(`.${end}`)).toBe(true);
    expect(L.endPages(t, lay)).toEqual(new Map([[1, end]]));
  });
  it('is written with that page in a Word file', async () => {
    const pages = noted().paras.map(() => '1');
    const xml = strFromU8(unzipSync(await writeDocx(noted(), { ...deps, pages: () => pages, endnotePages: () => new Map([[1, '7']]) }))['word/document.xml']);
    const text = xml.replace(/<w:instrText[^>]*>[^<]*<\/w:instrText>/g, '').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '');
    expect(text).toMatch(/xylene, 7/);
    expect(text).toMatch(/toluene, 1/);
  });
  it('lists the endnote\'s page after those in the text', () => {
    const t = { ...noted(), paras: noted().paras.map((p, i) => (i === 5 ? { xe: [{ main: 'xylene' }] } : p)) };
    expect(indexItems(t, (p, end) => (end !== undefined ? '9' : String(p))).find((i) => i.text === 'xylene')?.pages.map((p) => p.label)).toEqual(['5', '9']);
    expect(toaItems(t, 0, (_p, end) => (end !== undefined ? '9' : '1')).find((i) => i.level === 1)?.pages.map((p) => p.label)).toEqual(['9']);
  });
});

describe('RTF files with index entries and citations in notes and text boxes', () => {
  const marks = (t: DocText, kind: string) => Object.values(t.objects).filter((o) => o.kind === kind).map((o) => ((o as { paras?: ParaStyle[] }).paras ?? []).map((p) => [p.xe ?? [], p.ta ?? []]));
  it('keeps those of each paragraph of a footnote, an endnote and a text box when saved as RTF and opened again', async () => {
    const t = docOf(['Text ', 1, ' and ', 2, ' and ', 3, ' end'], {
      1: { kind: 'note', runs: [{ text: 'First\nSecond\nLine' }], paras: [{ xe: [{ main: 'xylene' }] }, { ta: [cite('Example Act', 1)] }, { soft: true, xe: [{ main: 'toluene' }] }] },
      2: { kind: 'note', end: true, runs: [{ text: 'End' }], paras: [{ xe: [{ main: 'benzene', sub: 'dry' }] }] },
      3: box({ runs: [{ text: 'One\nTwo' }], paras: [{}, { xe: [{ main: 'hexane' }] }] }),
    }, [{ xe: [{ main: 'body' }] }]);
    const back = readRtf(await writeRtf(t, {})).doc;
    expect(marks(back, 'note')).toEqual([[[[{ main: 'xylene' }], []], [[], [cite('Example Act', 1)]], [[{ main: 'toluene' }], []]], [[[{ main: 'benzene', sub: 'dry' }], []]]]);
    expect(marks(back, 'textbox')).toEqual([[[[], []], [[{ main: 'hexane' }], []]]]);
    expect(back.paras.flatMap((p) => p.xe ?? [])).toEqual([{ main: 'body' }]);
  });
  it('reads one Word wrote after its text, in the second paragraph of a footnote (RTF 1.9.1, Footnotes and Fields)', () => {
    const src = '{\\rtf1\\ansi Body{\\footnote \\pard\\plain{\\super\\chftn} One\\par Two{\\field{\\*\\fldinst{ XE "xylene" }}{\\fldrslt}}} after\\par}';
    expect(marks(readRtf(strToU8(src)).doc, 'note')).toEqual([[[[], []], [[{ main: 'xylene' }], []]]]);
  });
});

describe('a Word file with a damaged part, saved again', () => {
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  /** A Word file written here with a part added, not well-formed (XML 1.0, 2.1: an element left open). */
  async function withBad(t: DocText, type: string, target: string): Promise<Uint8Array> {
    const files = unzipSync(await writeDocx(t, deps));
    const rels = 'word/_rels/document.xml.rels';
    const had = strFromU8(files[rels]).replace(/<Relationship [^>]*\/>/g, (el) => (el.includes(`Type="${type}"`) ? '' : el));
    files[rels] = strToU8(had.replace('</Relationships>', `<Relationship Id="rIdBad" Type="${type}" Target="${target}"/></Relationships>`));
    // (a closing tag at its end, as a file damaged in the middle has)
    files[`word/${target}`] = strToU8('<?xml version="1.0"?><w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:unclosed></w:fonts>');
    return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new Uint8Array(v)])));
  }
  it('is not given its damaged font table back', async () => {
    const { doc, warnings } = await readDocx(await withBad(docOf(['Hello'], {}), `${REL}fontTable`, 'fontTable.xml'));
    expect(warnings.join(' ')).toMatch(/font list of this file was damaged/);
    const saved = unzipSync(await writeDocx(doc, deps));
    expect(Object.keys(saved).filter((k) => strFromU8(saved[k]).includes('<w:unclosed>'))).toEqual([]);
  });
  // ([MS-DOCX] 2.5.1 and 2.6: the parts Word 365 keeps each comment's lasting id and UTC time in)
  it.each([
    ['http://schemas.microsoft.com/office/2016/09/relationships/commentsIds', 'commentsIds.xml'],
    ['http://schemas.microsoft.com/office/2018/08/relationships/commentsExtensible', 'commentsExtensible.xml'],
  ])('says only the times and IDs were left out when %s is damaged, with the comments kept', async (type, target) => {
    const t = docOf(['Hello'], {});
    const withComment: DocText = { ...t, runs: markComment(t.runs, 0, 5, 1), comments: { 1: { author: 'Researcher', date: '2026-12-16T10:00:00Z', text: 'Check this' } } };
    const { doc, warnings } = await readDocx(await withBad(withComment, type, target));
    expect(Object.values(doc.comments ?? {}).map((c) => c.text)).toEqual(['Check this']);
    expect(warnings.join(' ')).toMatch(/times and lasting IDs of this file's comments were damaged/);
    expect(warnings.join(' ')).not.toMatch(/The comments of this file/);
  });
});

describe('an Excel workbook counting from 1904 whose styles are damaged', () => {
  const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => new Uint8Array() };
  const open = async (date1904: boolean) => {
    const wb = new Workbook(['Sheet1']);
    wb.build(() => wb.sheet.setInput(0, 0, '1/2/2024'));
    if (date1904) wb.date1904 = true;
    const files = unzipSync(await writeXlsx(wb, pictures));
    files['xl/styles.xml'] = strToU8('<?xml version="1.0"?><root><unclosed>');
    return (await readXlsx(zipSync(files))).warnings.join(' ');
  };
  it('says its dates may be about four years too early; one counting from 1900 says nothing of dates', async () => {
    // (the two date systems are 1,462 days apart: ECMA-376 Part 1, 18.17.4.1)
    expect(await open(true)).toMatch(/counts its dates from 1904.*1,462 days/);
    expect(await open(false)).not.toMatch(/1904/);
  });
});

describe('File ▸ Print of a turned object on a sheet near the edge of the cells printed', () => {
  const SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
  const pdeps = { cellHtml: () => ({ attrs: '', body: '' }), rowHeight: () => 20 };
  // (a 300 x 20 box turned 90 degrees about its middle covers 20 x 300 there: its middle at row 10, columns A and B 64 px wide)
  const sheet = (at: { dx: number; dy: number }, rot?: number, w = 300, h = 20) => {
    const wb = new Workbook(['Sheet1']);
    wb.build(() => wb.sheet.setInput(0, 0, 'x'));
    const o: SheetObject = { id: 1, kind: 'picture', at: { row: 0, col: 0, ...at }, w, h, src: SRC, ...(rot === undefined ? {} : { rot }) };
    wb.sheet.objects = [o];
    return wb;
  };
  const opts = { selection: { r1: 0, c1: 0, r2: 1, c2: 0 }, file: '' };
  it('prints one whose turned part is on the page, though its box before the turn is not', () => {
    // (before the turn it is at y 100 to 120, under the two 20 px rows; turned, from -40 to 260)
    const wb = sheet({ dx: -130, dy: 100 }, 90);
    expect(objectsPrinted(wb.sheet, pdeps, opts)).toHaveLength(1);
    expect(printSheet(wb, wb.sheet, pdeps, opts)!.pages.join('')).toContain('rotate(90');
    expect(objectsPrinted(sheet({ dx: -130, dy: 100 }).sheet, pdeps, opts)).toHaveLength(0);
    expect(objectsPrinted(sheet({ dx: -130, dy: 100 }, NaN).sheet, pdeps, opts)).toHaveLength(0);
  });
  it('leaves out one whose turned part is off the page, though its box before the turn is on it', () => {
    // (before the turn it covers x 10 to 310; turned, only 150 to 170, right of the one column printed)
    expect(objectsPrinted(sheet({ dx: 10, dy: 0 }).sheet, pdeps, opts)).toHaveLength(1);
    expect(objectsPrinted(sheet({ dx: 10, dy: 0 }, 90).sheet, pdeps, opts)).toHaveLength(0);
  });
  it('counts a turned cut piece as left out by where it shows', async () => {
    const wb = sheet({ dx: 0, dy: 0 }, 90, 300, 40);
    const o: SheetObject = { ...wb.sheet.objects[0], crop: { l: 0.99, t: 0, r: -2, b: 0 } };
    const W = 40, rgba = new Uint8Array(W * W * 4).fill(255);
    const cut = await cropSheetPictures([o], async () => ({ w: W, h: W, rgba }), wb.sheet, undefined, onPrintedPage(wb.sheet, pdeps, opts));
    // (the piece turns up above the sheet, at y about -130 with x from 130 to 170)
    expect(cut).toMatchObject({ missed: 1, objects: [] });
  });
});

describe('the note of a compiled SI on an mzML report that can\'t be read', () => {
  const ODF = 'urn:oasis:names:tc:opendocument:xmlns:manifest:1.0';
  const type = 'application/vnd.oasis.opendocument.spreadsheet';
  // (ODF 1.3 Part 2, 3.3 and 4.8: mimetype first and stored, the manifest giving the encrypted file's encryption-data)
  const locked = () => zipSync({
    mimetype: [strToU8(type), { level: 0 }],
    'META-INF/manifest.xml': strToU8(`<?xml version="1.0"?><manifest:manifest xmlns:manifest="${ODF}"><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"><manifest:encryption-data/></manifest:file-entry></manifest:manifest>`),
  });
  it.each([
    ['has a password', locked, /peaks\.mzML could not be read \(it is protected with a password\)/],
    ['is damaged', () => strToU8('<mzML><run>'), /peaks\.mzML could not be read \(it may be damaged\)/],
  ] as const)('says so when it %s', async (_why, bytes, note) => {
    const p = await SiProject.create(new MemoryFolder('Example'), 'Example');
    const sec = await p.addSection('data', 'Compounds');
    const c = await p.addCompound(sec.id, undefined, 'Listed');
    await p.addHrmsReport(c, 'peaks.mzML', bytes());
    await p.setHrmsPrint(c, true);
    const { notes } = await compileSi(p, { contentsOf: () => null, sizeOf: () => null, facts: async (ms) => ms.map(() => null) });
    expect(notes.join('\n')).toMatch(note);
  });
});
