// @vitest-environment jsdom
//
// ODT and legacy .doc fixes (coordination issue 226): pictures in WebP and BMP, table titles and
// notes, list numbering that starts again or goes on, page number fields, and numbered lists in .doc
// files. The files are built here: ODF 1.3 (OASIS) text documents and a Word 97 file by [MS-DOC].

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8, strToU8 } from 'fflate';
import { newDocument, type DocText } from '../src/document/document';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { readDoc } from '../src/io/doc-binary';
import { cfbStreams, writeCfb } from '../src/io/cfb';
import { listInfo, listMarkers } from '../src/text/paragraphs';
import * as rt from '../src/richtext';
import type { ParaStyle, TextRun } from '../src/model';
import { Buf, makeDoc, sprm } from './doc-binary-maker';

// ---------------------------------------------------------------- .doc lists

/** An LVL ([MS-DOC] 2.9.150): its LVLF (28 bytes; iStartAt, nfc, no property bytes), then its number text. */
function lvl(start: number, nfc: number): number[] {
  const b = new Buf();
  b.u32(start).u8(nfc).at(24).u8(0).u8(0).at(28);
  b.u16(0);
  return b.b;
}

/** An LSTF ([MS-DOC] 2.9.149): the list id, a template id, nine styles, and whether it has one level. */
function lstf(lsid: number, simple: boolean): number[] {
  const b = new Buf();
  b.u32(lsid).u32(0).at(26).u8(simple ? 1 : 0).u8(0);
  return b.b;
}

/** A .doc with lists: PlfLst and PlfLfo in its table stream, their places in its FIB (entries 73 and 74 of FibRgFcLcb97). */
function docWithLists(
  paras: { text: string; pap?: number[] }[],
  lists: { lsid: number; simple: boolean; levels: number[][] }[],
  lfos: { lsid: number; starts?: [level: number, start: number][] }[],
): Uint8Array {
  const base = makeDoc(paras);
  const streams = cfbStreams(base);
  const wd = new Uint8Array(streams.get('WordDocument')!);
  const tb = new Buf();
  tb.b.push(...streams.get('1Table')!);
  const lst = tb.length;
  tb.u16(lists.length);
  for (const l of lists) tb.bytes(lstf(l.lsid, l.simple));
  for (const l of lists) for (const v of l.levels) tb.bytes(v);
  const lstLen = tb.length - lst;
  const lfo = tb.length;
  tb.u32(lfos.length);
  for (const o of lfos) { tb.u32(o.lsid).u32(0).u32(0).u8(o.starts?.length ?? 0).u8(0).u8(0).u8(0); }
  for (const o of lfos) {
    tb.u32(0xffffffff);
    // an LFOLVL: iStartAt, then iLvl (4 bits) and fStartAt (0x10)
    for (const [level, start] of o.starts ?? []) tb.u32(start).u32(level | 0x10);
  }
  const lfoLen = tb.length - lfo;
  // FibRgFcLcb97 begins at 154 in a file made by makeDoc
  const put = (off: number, v: number) => { wd[off] = v & 0xff; wd[off + 1] = (v >> 8) & 0xff; wd[off + 2] = (v >> 16) & 0xff; wd[off + 3] = (v >>> 24) & 0xff; };
  put(154 + 8 * 73, lst); put(154 + 8 * 73 + 4, lstLen);
  put(154 + 8 * 74, lfo); put(154 + 8 * 74 + 4, lfoLen);
  return writeCfb([['WordDocument', wd], ['1Table', new Uint8Array(tb.b)]]);
}

const ilfo = (n: number, level = 0) => [...sprm(0x460b, n & 0xff, n >> 8), ...(level ? sprm(0x260a, level) : [])];
// [MS-DOC] MSONFC: 0 Arabic numbers, 4 lowercase letters, 23 a bullet
const ARABIC = 0, LOWER_LETTER = 4, BULLET = 23;

describe('Legacy .doc lists', () => {
  it('opens a numbered list as numbers, not bullets, going on after other text', () => {
    const bytes = docWithLists(
      [
        { text: 'Alpha\r', pap: ilfo(1) }, { text: 'Beta\r', pap: ilfo(1) }, { text: 'Plain\r' }, { text: 'Gamma\r', pap: ilfo(1) },
        { text: 'Dot\r', pap: ilfo(2) },
      ],
      [{ lsid: 7, simple: true, levels: [lvl(1, ARABIC)] }, { lsid: 8, simple: true, levels: [lvl(1, BULLET)] }],
      [{ lsid: 7 }, { lsid: 8 }],
    );
    const { doc } = readDoc(bytes);
    expect(doc.paras.map((p) => p.list)).toEqual(['number', 'number', undefined, 'number', 'bullet']);
    // (Word numbers the list 1, 2, then 3 after the plain paragraph: it is one list)
    expect(listMarkers(doc.paras)).toEqual(['1.', '2.', null, '3.', '•']);
  });

  it('starts a list at its own number and again where a list override says', () => {
    const bytes = docWithLists(
      [{ text: 'Seven\r', pap: ilfo(1) }, { text: 'Eight\r', pap: ilfo(1) }, { text: 'Restart\r', pap: ilfo(2) }, { text: 'Next\r', pap: ilfo(2) }],
      [{ lsid: 7, simple: true, levels: [lvl(7, ARABIC)] }],
      [{ lsid: 7 }, { lsid: 7, starts: [[0, 3]] }],
    );
    const { doc } = readDoc(bytes);
    expect(listMarkers(doc.paras)).toEqual(['7.', '8.', '3.', '4.']);
  });

  it('numbers the levels of a nine-level list, a level below starting again under each item', () => {
    const levels = [lvl(1, ARABIC), lvl(1, LOWER_LETTER), ...Array.from({ length: 7 }, () => lvl(1, ARABIC))];
    const bytes = docWithLists(
      [{ text: 'One\r', pap: ilfo(1) }, { text: 'Sub\r', pap: ilfo(1, 1) }, { text: 'Sub two\r', pap: ilfo(1, 1) }, { text: 'Two\r', pap: ilfo(1) }, { text: 'Sub again\r', pap: ilfo(1, 1) }],
      [{ lsid: 9, simple: false, levels }],
      [{ lsid: 9 }],
    );
    const { doc } = readDoc(bytes);
    expect(doc.paras.map((p) => p.level ?? 0)).toEqual([0, 1, 1, 0, 1]);
    const info = listInfo(doc.paras);
    expect(info.map((i) => i.n)).toEqual([1, 1, 2, 2, 1]);
    expect(doc.paras.every((p) => p.list === 'number')).toBe(true);
  });

  it('keeps showing a list the file does not describe as bullets', () => {
    const { doc } = readDoc(makeDoc([{ text: 'Item\r', pap: ilfo(1) }]));
    expect(doc.paras[0].list).toBe('bullet');
  });
});

// ---------------------------------------------------------------- ODT

const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"';

function odt(auto: string, body: string, extra: [string, Uint8Array][] = []): Uint8Array {
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:automatic-styles>${auto}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  return zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(content), true], ...extra.map(([k, v]): [string, Uint8Array, boolean] => [k, v, false])]);
}

const doc = (runs: TextRun[], paras: ParaStyle[], objects: DocText['objects'] = {}): DocText => ({ ...newDocument(), runs, paras, objects });
const contentOf = async (t: DocText) => strFromU8(unzipSync(await writeOdt(t))['content.xml']);
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));

/** A document of paragraphs of text, each with its paragraph style. */
function paragraphs(items: [string, ParaStyle][]): DocText {
  const runs: TextRun[] = [];
  items.forEach(([text], i) => runs.push({ text: i < items.length - 1 ? `${text}\n` : text }));
  return doc(runs, items.map(([, ps]) => ps));
}

// (a few bytes that start as the file types do: BMP's "BM" and WebP's RIFF container, RFC 2397 data: URLs of them)
const BMP = new Uint8Array([0x42, 0x4d, 0x3a, 0, 0, 0, 0, 0, 0, 0, 0x36, 0, 0, 0, 0x28, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0x18, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 0xff, 0]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x1a, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c, 0x0d, 0, 0, 0, 0x2f, 0, 0, 0, 0x10, 0x07, 0x10, 0x11, 0x11, 0x88, 0x88, 0xfe, 0x07, 0]);

const frame = (href: string) => `<draw:frame draw:name="F" text:anchor-type="as-char" svg:width="72pt" svg:height="36pt"><draw:image xlink:href="${href}" xlink:type="simple"/></draw:frame>`;
const pictures = (t: DocText) => Object.values(t.objects).filter((o) => o.kind === 'picture');

describe('ODT pictures in BMP and WebP', () => {
  it('opens BMP and WebP pictures, by their bytes or their names', () => {
    const bytes = odt('', `<text:p>${frame('Pictures/a.bmp')}</text:p><text:p>${frame('Pictures/b.webp')}</text:p><text:p>${frame('Pictures/c')}</text:p>`,
      [['Pictures/a.bmp', BMP], ['Pictures/b.webp', WEBP], ['Pictures/c', BMP]]);
    const { doc: d, warnings } = readOdt(bytes);
    const srcs = pictures(d).map((o) => o.kind === 'picture' ? o.src : '');
    expect(srcs).toEqual([`data:image/bmp;base64,${b64(BMP)}`, `data:image/webp;base64,${b64(WEBP)}`, `data:image/bmp;base64,${b64(BMP)}`]);
    expect(warnings).toEqual([]);
  });

  it('saves BMP and WebP pictures as they are, with their own media types', async () => {
    const t = doc([{ obj: 1, text: '￼' }, { text: '\n' }, { obj: 2, text: '￼' }], [{}, {}], {
      1: { kind: 'picture', src: `data:image/bmp;base64,${b64(BMP)}`, w: 72, h: 36, px: { w: 1, h: 1 } },
      2: { kind: 'picture', src: `data:image/webp;base64,${b64(WEBP)}`, w: 72, h: 36, px: { w: 1, h: 1 } },
    });
    const warned: string[] = [];
    const files = unzipSync(await writeOdt(t, { warn: (n) => warned.push(n) }));
    expect(warned).toEqual([]);
    expect(Array.from(files['Pictures/image1.bmp'])).toEqual(Array.from(BMP));
    expect(Array.from(files['Pictures/image2.webp'])).toEqual(Array.from(WEBP));
    const manifest = strFromU8(files['META-INF/manifest.xml']);
    expect(manifest).toContain('manifest:full-path="Pictures/image1.bmp" manifest:media-type="image/bmp"');
    expect(manifest).toContain('manifest:full-path="Pictures/image2.webp" manifest:media-type="image/webp"');
  });

  it('keeps them through a save and open, in a table cell too', async () => {
    const cell = { runs: [{ obj: 2, text: '￼' }] };
    const t = doc([{ obj: 1, text: '￼' }, { text: '\n' }, { obj: 3, text: '￼' }], [{}, {}], {
      1: { kind: 'picture', src: `data:image/webp;base64,${b64(WEBP)}`, w: 72, h: 36, px: { w: 1, h: 1 } },
      2: { kind: 'picture', src: `data:image/bmp;base64,${b64(BMP)}`, w: 36, h: 18, px: { w: 1, h: 1 } },
      3: { kind: 'table', table: { cols: [100], head: 0, lines: 'grid', rows: [[cell]] } },
    });
    const back = readOdt(await writeOdt(t)).doc;
    const srcs = Object.values(back.objects).flatMap((o) => o.kind === 'picture' ? [o.src] : []);
    expect(srcs.sort()).toEqual([`data:image/bmp;base64,${b64(BMP)}`, `data:image/webp;base64,${b64(WEBP)}`]);
  });
});

describe('ODT table titles and notes', () => {
  const table = (title?: string, notes?: string) => ({
    kind: 'table' as const,
    table: { cols: [100, 100], head: 1, lines: 'grid' as const, rows: [[{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield' }] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '85%' }] }]], ...(title ? { title: [{ text: title }] } : {}), ...(notes ? { notes: [{ text: notes }] } : {}) },
  });

  it('writes a table\'s title above it and its notes below it', async () => {
    const t = doc([{ text: 'Intro\n' }, { obj: 1, text: '￼' }, { text: '\nAfter' }], [{}, {}, {}], { 1: table('Table 1. Solvent screen', 'a Isolated yield.') });
    const content = await contentOf(t);
    const at = (s: string) => content.indexOf(s);
    expect(at('Table 1. Solvent screen')).toBeGreaterThan(at('Intro'));
    expect(at('Table 1. Solvent screen')).toBeLessThan(at('<table:table '));
    expect(at('a Isolated yield.')).toBeGreaterThan(at('</table:table>'));
    expect(at('a Isolated yield.')).toBeLessThan(at('After'));
  });

  it('opens them again as the table\'s title and notes, not as paragraphs of the text', async () => {
    const t = doc([{ text: 'Intro\n' }, { obj: 1, text: '￼' }, { text: '\nAfter' }], [{}, {}, {}], { 1: table('Table 1. Solvent screen', 'a Isolated yield.') });
    const back = readOdt(await writeOdt(t)).doc;
    expect(rt.plainText(back.runs).replace(/￼/g, '#')).toBe('Intro\n#\nAfter');
    const tb = Object.values(back.objects).find((o) => o.kind === 'table');
    expect(tb?.kind === 'table' && rt.plainText(tb.table.title ?? [])).toBe('Table 1. Solvent screen');
    expect(tb?.kind === 'table' && rt.plainText(tb.table.notes ?? [])).toBe('a Isolated yield.');
    // (and without them, none)
    const plain = readOdt(await writeOdt(doc([{ obj: 1, text: '￼' }], [{}], { 1: table() }))).doc;
    const tp = Object.values(plain.objects).find((o) => o.kind === 'table');
    expect(tp?.kind === 'table' && tp.table.title).toBeUndefined();
    expect(tp?.kind === 'table' && tp.table.notes).toBeUndefined();
  });

  it('keeps a title or notes of several lines', async () => {
    const t = doc([{ obj: 1, text: '￼' }], [{}], { 1: { kind: 'table', table: { ...(table().table), title: [{ text: 'Table 2.' }, { text: '\n' }, { text: 'Second line' }], notes: [{ text: 'Note one\nNote two' }] } } });
    const back = readOdt(await writeOdt(t)).doc;
    const tb = Object.values(back.objects).find((o) => o.kind === 'table');
    expect(tb?.kind === 'table' && rt.plainText(tb.table.title ?? [])).toBe('Table 2.\nSecond line');
    expect(tb?.kind === 'table' && rt.plainText(tb.table.notes ?? [])).toBe('Note one\nNote two');
  });
});

describe('ODT list numbering', () => {
  const NUMBERED = '<text:list-style style:name="L1"><text:list-level-style-number text:level="1" style:num-format="1"/></text:list-style>';
  const items = (...xs: string[]) => xs.map((x) => `<text:list-item><text:p>${x}</text:p></text:list-item>`).join('');
  const markers = (b: Uint8Array) => listMarkers(readOdt(b).doc.paras);

  it('starts an item at its text:start-value and counts on from it', () => {
    const body = `<text:list text:style-name="L1"><text:list-item><text:p>A</text:p></text:list-item><text:list-item text:start-value="5"><text:p>B</text:p></text:list-item>${items('C')}</text:list>`;
    expect(markers(odt(NUMBERED, body))).toEqual(['1.', '5.', '6.']);
  });

  it('starts a list at the number its level style says', () => {
    const style = '<text:list-style style:name="L3"><text:list-level-style-number text:level="1" style:num-format="1" text:start-value="3"/></text:list-style>';
    expect(markers(odt(style, `<text:list text:style-name="L3">${items('A', 'B')}</text:list>`))).toEqual(['3.', '4.']);
  });

  it('starts a second list again at 1, even right after the first', () => {
    const body = `<text:list text:style-name="L1">${items('A', 'B')}</text:list><text:list text:style-name="L1">${items('C', 'D')}</text:list>`;
    expect(markers(odt(NUMBERED, body))).toEqual(['1.', '2.', '1.', '2.']);
  });

  it('goes on counting in a list that says text:continue-numbering, past the text between', () => {
    const body = `<text:list text:style-name="L1">${items('A', 'B')}</text:list><text:p>Plain</text:p><text:list text:style-name="L1" text:continue-numbering="true">${items('C')}</text:list>`;
    expect(markers(odt(NUMBERED, body))).toEqual(['1.', '2.', null, '3.']);
  });

  it('goes on from the list text:continue-list names', () => {
    const body = `<text:list xml:id="list1" text:style-name="L1">${items('A', 'B')}</text:list><text:list xml:id="list2" text:style-name="L1">${items('X')}</text:list><text:p>Plain</text:p><text:list text:style-name="L1" text:continue-list="list1">${items('C')}</text:list>`;
    expect(markers(odt(NUMBERED, body))).toEqual(['1.', '2.', '1.', null, '3.']);
  });

  it('counts the items of a list in a table cell the same way', () => {
    const cell = `<text:list text:style-name="L1"><text:list-item><text:p>A</text:p></text:list-item><text:list-item text:start-value="4"><text:p>B</text:p></text:list-item></text:list>`;
    const body = `<table:table><table:table-column/><table:table-row><table:table-cell>${cell}</table:table-cell></table:table-row></table:table>`;
    const d = readOdt(odt(NUMBERED, body)).doc;
    const tb = Object.values(d.objects).find((o) => o.kind === 'table');
    const ps = tb?.kind === 'table' ? tb.table.rows[0][0].paras ?? [] : [];
    expect(listMarkers(ps)).toEqual(['1.', '4.']);
  });

  it('writes an item that restarts or skips as one with its own start value, and opens it as it was', async () => {
    const N: ParaStyle = { list: 'number' };
    const t = paragraphs([['One', N], ['Two', N], ['Again', { ...N, startAt: 1 }], ['Next', N], ['Plain', {}], ['Three', { ...N, startAt: 3 }], ['Four', N]]);
    expect(listMarkers(t.paras)).toEqual(['1.', '2.', '1.', '2.', null, '3.', '4.']);
    const content = await contentOf(t);
    expect(content).toContain('<text:list-item text:start-value="1">');
    expect(content).toContain('<text:list-item text:start-value="3">');
    const back = readOdt(await writeOdt(t)).doc;
    expect(listMarkers(back.paras)).toEqual(listMarkers(t.paras));
  });

  it('keeps the numbers of a nested list through a save and open', async () => {
    const N: ParaStyle = { list: 'number' };
    const t = paragraphs([['One', N], ['Sub', { ...N, level: 1 }], ['Sub two', { ...N, level: 1 }], ['Two', N], ['Sub again', { ...N, level: 1, startAt: 4 }]]);
    const want = listMarkers(t.paras);
    expect(want).toEqual(['1.', 'a.', 'b.', '2.', 'd.']);
    const back = readOdt(await writeOdt(t)).doc;
    expect(listMarkers(back.paras)).toEqual(want);
    expect(listInfo(back.paras).map((i) => i.n)).toEqual([1, 1, 2, 2, 4]);
  });
});

describe('ODT page number fields', () => {
  it('opens a page number and a page count as live fields, not the numbers they showed', () => {
    const body = '<text:p>Page <text:page-number text:select-page="current">4</text:page-number> of <text:page-count>9</text:page-count></text:p>';
    const d = readOdt(odt('', body)).doc;
    const fields = Object.values(d.objects).filter((o) => o.kind === 'field');
    expect(fields).toEqual([{ kind: 'field', code: 'page' }, { kind: 'field', code: 'numpages' }]);
    expect(rt.plainText(d.runs)).not.toContain('4');
  });

  it('leaves the page before or after as the text it shows', () => {
    const body = '<text:p><text:page-number text:select-page="previous">3</text:page-number> <text:page-number text:select-page="current" text:page-adjust="1">5</text:page-number></text:p>';
    const d = readOdt(odt('', body)).doc;
    expect(Object.values(d.objects)).toEqual([]);
    expect(rt.plainText(d.runs)).toBe('3 5');
  });

  it('saves them as page number and page count fields and opens them as fields again', async () => {
    const t = doc([{ text: 'Page ' }, { obj: 1, text: '￼' }, { text: ' of ' }, { obj: 2, text: '￼' }], [{}], {
      1: { kind: 'field', code: 'page' }, 2: { kind: 'field', code: 'numpages' },
    });
    const content = await contentOf(t);
    expect(content).toContain('<text:page-number text:select-page="current">1</text:page-number>');
    expect(content).toContain('<text:page-count>1</text:page-count>');
    const back = readOdt(await writeOdt(t)).doc;
    expect(Object.values(back.objects).map((o) => o.kind === 'field' ? o.code : o.kind)).toEqual(['page', 'numpages']);
  });
});
