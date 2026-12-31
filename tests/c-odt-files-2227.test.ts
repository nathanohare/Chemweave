// @vitest-environment jsdom
//
// OpenDocument text files (.odt), coordinators #2227. Elements and attributes as the OpenDocument 1.3 standard
// (OASIS, part 3) defines them; an edge two cells share is written once, as LibreOffice 24.2 writes it.
// (no source needed for chemistry: the texts hold none)

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8, strToU8, zlibSync } from 'fflate';
import { newDocument, runStyleOf, type DocText } from '../src/document/document';
import { resolveTable } from '../src/document/table-styles';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { listMarkers } from '../src/text/paragraphs';
import type { TableData, TextRun } from '../src/model';

const NS = 'office style text table drawing:draw xsl-fo-compatible:fo svg-compatible:svg'.split(' ').map((k) => { const [n, p] = k.split(':'); return `xmlns:${p ?? n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`; }).join(' ') + ' xmlns:xlink="http://www.w3.org/1999/xlink"';
/** A black PNG of 300 by 300 pixels that says it has `perMetre` pixels a metre (pHYs, PNG 1.2, 4.2.4.2). */
function png(perMetre: number): Uint8Array {
  const be = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const crc = (b: number[]) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return be(~c >>> 0); };
  const chunk = (name: string, data: number[]) => { const b = [...strToU8(name), ...data]; return [...be(data.length), ...b, ...crc(b)]; };
  return Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...be(300), ...be(300), 8, 2, 0, 0, 0]), ...chunk('pHYs', [...be(perMetre), ...be(perMetre), 1]), ...chunk('IDAT', [...zlibSync(new Uint8Array(300 * 901))]), ...chunk('IEND', [])]);
}
interface Parts { auto?: string; styles?: string; layout?: string; picture?: Uint8Array }
function odt(body: string, p: Parts = {}): Uint8Array {
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:automatic-styles>${p.auto ?? ''}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  const styles = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NS}><office:styles>${p.styles ?? ''}</office:styles><office:automatic-styles>${p.layout ?? ''}</office:automatic-styles><office:master-styles>${p.layout ? '<style:master-page style:name="Standard" style:page-layout-name="pl"/>' : ''}</office:master-styles></office:document-styles>`;
  return zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(content), true], ['styles.xml', strToU8(styles), true],
    ...(p.picture ? [['Pictures/a.png', p.picture, false] as [string, Uint8Array, boolean]] : []),
  ]);
}
const N = runStyleOf(newDocument().styles.Normal);
const cell = (text: string, more: Partial<TableData['rows'][0][0]> = {}) => ({ runs: [{ ...N, text }], ...more });
const table = (more: Partial<TableData> = {}): TableData => ({ cols: [80, 90, 100], lines: 'grid', rows: [0, 1, 2].map((r) => [0, 1, 2].map((c) => cell(`${r}${c}`))), ...more });
const docOf = (t: TableData): DocText => ({ ...newDocument(), runs: [{ ...N, obj: 1, text: '￼' }], paras: [{}], objects: { 1: { kind: 'table', table: t } } });
const content = async (t: DocText) => strFromU8(unzipSync(await writeOdt(t))['content.xml']);
const tableOf = (d: DocText): TableData => { const o = Object.values(d.objects).find((x) => x.kind === 'table'); if (o?.kind !== 'table') throw new Error('no table'); return o.table; };
const again = async (t: TableData) => tableOf(readOdt(await writeOdt(docOf(t))).doc);
const textRun = (d: DocText, text: string): TextRun => { const r = d.runs.find((x) => x.text.includes(text)); if (!r) throw new Error(`no run ${text}`); return r; };
/** What a table draws: its lines and shading. */
const drawn = (t: TableData) => { const { h, v, fill } = resolveTable(t); const line = (b: { w: number; style: string; color: string } | null) => (b && b.style !== 'none' ? `${b.style} ${b.w} ${b.color.toLowerCase()}` : ''); return { h: h.map((r) => r.map(line)), v: v.map((r) => r.map(line)), fill: fill.map((r) => r.map((x) => x?.toLowerCase() ?? '')) }; };

const cellStyle = (name: string, props: string) => `<style:style style:name="${name}" style:family="table-cell"><style:table-cell-properties ${props}/></style:style>`;
const grid = (rows: string[][], cols = '', attrs = '') => `<table:table ${attrs}>${cols || `<table:table-column table:number-columns-repeated="${rows[0].length}"/>`}${rows.map((r) => `<table:table-row>${r.map((s, k) => `<table:table-cell${s ? ` table:style-name="${s}"` : ''}><text:p>c${k}</text:p></table:table-cell>`).join('')}</table:table-row>`).join('')}</table:table>`;

describe('ODT table lines', () => {
  it('keeps a table with no lines, the ACS rules and the grid as they are', async () => {
    for (const lines of ['none', 'acs', 'grid'] as const) {
      const t = await again(table({ lines, head: 1 }));
      expect(t.lines).toBe(lines);
      expect(t.rows.flat().every((c) => !c.borders)).toBe(true);
    }
  });

  it('keeps the lines cells have of their own', async () => {
    const t = table({ lines: 'none' });
    t.rows[1][1].borders = { top: { style: 'double', w: 0.75, color: '#c00000' }, left: { style: 'dashed', w: 1.5, color: '#0070c0' } };
    t.rows[2][2].borders = { bottom: { style: 'single', w: 2.25, color: '#000000' }, right: { style: 'dotted', w: 1, color: '#000000' } };
    expect(drawn(await again(t))).toEqual(drawn(t));
  });

  it('keeps the lines round joined cells', async () => {
    const t = table({ lines: 'none' });
    t.rows[0][0] = cell('wide', { span: 2, rowSpan: 2, borders: { bottom: { style: 'single', w: 1, color: '#000000' }, right: { style: 'single', w: 1, color: '#000000' } } });
    expect(drawn(await again(t))).toEqual(drawn(t));
  });

  it('keeps a line along part of a joined cell, above it or beside it', async () => {
    const red = { style: 'single' as const, w: 1, color: '#c00000' };
    for (const k of [0, 1]) {
      const above = table({ lines: 'none' }), beside = table({ lines: 'none' });
      above.rows[1][0] = cell('wide', { span: 2 });
      above.rows[0][k].borders = { bottom: red };
      beside.rows[0][1] = cell('tall', { rowSpan: 2 });
      beside.rows[k][0].borders = { right: red };
      for (const t of [above, beside]) expect(drawn(await again(t))).toEqual(drawn(t));
    }
  });

  it('writes an edge two cells share once', async () => {
    const xml = await content(docOf(table()));
    const styles = [...xml.matchAll(/<style:style style:name="Cell\d+"[^>]*><style:table-cell-properties([^>]*)\/>/g)].map((m) => m[1]);
    // (nine cells: four looks, for the last column and last row give their outer lines too)
    expect(styles).toHaveLength(4);
    expect(styles.filter((s) => /fo:border-right="0\.5pt solid #000000"/.test(s))).toHaveLength(2);
    expect(styles.filter((s) => /fo:border-bottom="0\.5pt solid #000000"/.test(s))).toHaveLength(2);
  });

  it('reads the lines of another program’s file, from the cell or from its column', () => {
    const auto = cellStyle('no', 'fo:border="none"') + cellStyle('under', 'fo:border-bottom="1pt solid #ff0000" fo:border-top="none" fo:border-left="none" fo:border-right="none"');
    expect(tableOf(readOdt(odt(grid([['no', 'no'], ['no', 'no']]), { auto })).doc).lines).toBe('none');
    const own = tableOf(readOdt(odt(grid([['no', 'under'], ['no', 'no']]), { auto })).doc);
    expect(drawn(own).h).toEqual([['', ''], ['', 'single 1 #ff0000'], ['', '']]);
    const byColumn = tableOf(readOdt(odt(grid([['', '']], '<table:table-column table:default-cell-style-name="no"/><table:table-column table:default-cell-style-name="under"/>'), { auto })).doc);
    expect(drawn(byColumn).h).toEqual([['', ''], ['', 'single 1 #ff0000']]);
  });

  it('a table whose cells say nothing of lines keeps the grid', () => {
    expect(tableOf(readOdt(odt(grid([['', '']]))).doc).lines).toBe('grid');
  });
});

describe('ODT table shading', () => {
  it('keeps a cell’s shading', async () => {
    const t = table();
    t.rows[0][1].fill = '#FFF2CC';
    expect((await again(t)).rows.map((r) => r.map((c) => c.fill))).toEqual([[undefined, '#fff2cc', undefined], [undefined, undefined, undefined], [undefined, undefined, undefined]]);
  });

  it('reads shading a row or the table gives its cells', () => {
    const auto = '<style:style style:name="T" style:family="table"><style:table-properties fo:background-color="#eeeeee"/></style:style><style:style style:name="R" style:family="table-row"><style:table-row-properties fo:background-color="#ddeeff"/></style:style>' + cellStyle('own', 'fo:background-color="#123456"');
    const body = '<table:table table:style-name="T"><table:table-column table:number-columns-repeated="2"/><table:table-row table:style-name="R"><table:table-cell><text:p>a</text:p></table:table-cell><table:table-cell table:style-name="own"><text:p>b</text:p></table:table-cell></table:table-row><table:table-row><table:table-cell><text:p>c</text:p></table:table-cell><table:table-cell><text:p>d</text:p></table:table-cell></table:table-row></table:table>';
    expect(tableOf(readOdt(odt(body, { auto })).doc).rows.map((r) => r.map((c) => c.fill))).toEqual([['#ddeeff', '#123456'], ['#eeeeee', '#eeeeee']]);
  });
});

describe('ODT cell margins and vertical alignment', () => {
  it('keeps the table’s cell margins and a cell’s own', async () => {
    const t = table({ pad: { top: 3, bottom: 4, left: 8, right: 9 } });
    t.rows[1][1].pad = { left: 20 };
    const back = await again(t);
    expect(back.pad).toEqual({ top: 3, bottom: 4, left: 8, right: 9 });
    expect(back.rows[1][1].pad).toEqual({ left: 20 });
    expect(back.rows[0][0].pad).toBeUndefined();
  });

  it('keeps text in the middle or at the bottom of its cell', async () => {
    const t = table();
    t.rows[0][0].valign = 'center'; t.rows[0][1].valign = 'bottom';
    expect((await again(t)).rows[0].map((c) => c.valign)).toEqual(['center', 'bottom', undefined]);
    expect(await content(docOf(t))).toContain('style:vertical-align="middle"');
  });
});

describe('ODT text columns', () => {
  it('keeps two columns and the space between them', async () => {
    const d = newDocument();
    const t: DocText = { ...d, page: { ...d.page, cols: 2, colGap: 24 } };
    expect(strFromU8(unzipSync(await writeOdt(t))['styles.xml'])).toMatch(/<style:columns fo:column-count="2" fo:column-gap="24pt"\/>/);
    expect(readOdt(await writeOdt(t)).doc.page).toMatchObject({ cols: 2, colGap: 24 });
  });

  it('keeps the columns of a later section, and says so when it has other paper', async () => {
    const d = newDocument(), said: string[] = [];
    const t: DocText = { ...d, runs: [{ ...N, text: 'a\nb' }], paras: [{}, { section: { kind: 'nextPage', page: { ...d.page, cols: 2 } } }] };
    const back = readOdt(await writeOdt(t, { warn: (n) => said.push(n) })).doc;
    expect(said).toEqual([]);
    expect(back.paras[1].section).toMatchObject({ kind: 'nextPage', page: { cols: 2 } });
    await writeOdt({ ...t, paras: [{}, { section: { kind: 'nextPage', page: { ...d.page, w: 400 } } }] }, { warn: (n) => said.push(n) });
    expect(said.some((n) => n.includes('paper size'))).toBe(true);
  });

  it('reads the space from the columns’ own sides', () => {
    const layout = '<style:page-layout style:name="pl"><style:page-layout-properties fo:page-width="612pt" fo:page-height="792pt"><style:columns fo:column-count="2" fo:column-gap="0pt"><style:column style:rel-width="1*" fo:start-indent="0pt" fo:end-indent="9pt"/><style:column style:rel-width="1*" fo:start-indent="9pt" fo:end-indent="0pt"/></style:columns></style:page-layout-properties></style:page-layout>';
    expect(readOdt(odt('<text:p>x</text:p>', { layout })).doc.page).toMatchObject({ cols: 2, colGap: 18 });
  });
});

describe('ODT text sizes in percent', () => {
  it('takes them of the parent style’s size, and of the paragraph’s for words', () => {
    const styles = '<style:style style:name="Base" style:family="paragraph"><style:text-properties fo:font-size="14pt"/></style:style><style:style style:name="Big" style:family="paragraph" style:parent-style-name="Base"><style:text-properties fo:font-size="150%"/></style:style>';
    const auto = '<style:style style:name="Half" style:family="text"><style:text-properties fo:font-size="50%"/></style:style>';
    const { doc } = readOdt(odt('<text:p text:style-name="Big">Large<text:span text:style-name="Half">small</text:span></text:p>', { styles, auto }));
    expect(textRun(doc, 'Large').size).toBe(21);
    expect(textRun(doc, 'small').size).toBe(10.5);
  });
});

describe('ODT links to files', () => {
  const linked = (link: string): DocText => ({ ...newDocument(), runs: [{ ...N, text: 'here', link }], paras: [{}] });
  it('writes a file beside the document as from outside the package, and reads it back', async () => {
    expect(await content(linked('data/my report #2.pdf'))).toContain('xlink:href="../data/my%20report%20%232.pdf"');
    for (const link of ['data/my report #2.pdf', '../up.pdf', 'https://example.org/a?b=1#c', 'mailto:jdoe@example.org']) expect(textRun(readOdt(await writeOdt(linked(link))).doc, 'here').link).toBe(link);
  });

  it('keeps links of kinds other programs open', async () => {
    for (const link of ['zotero://select/items/1', 'onenote:https://example.org/a', 'tel:+15550100']) expect(textRun(readOdt(await writeOdt(linked(link))).doc, 'here').link).toBe(link);
  });

  it('reads a link in a file an earlier version saved as it was written', async () => {
    const f = unzipSync(await writeOdt(linked('x')));
    f['meta.xml'] = strToU8(strFromU8(f['meta.xml']).replace(/<meta:user-defined.*?<\/meta:user-defined>/, ''));
    f['content.xml'] = strToU8(strFromU8(f['content.xml']).replace('"../x"', '"../up.pdf"'));
    expect(textRun(readOdt(zipFiles(Object.entries(f).map(([n, b]) => [n, b, true]))).doc, 'here').link).toBe('../up.pdf');
  });

  it('leaves out a link that would run a script', () => {
    const { doc } = readOdt(odt('<text:p><text:a xlink:href="javascript:alert(1)">bad</text:a> <text:a xlink:href="../a%20b.pdf">good</text:a></text:p>'));
    expect(textRun(doc, 'bad').link).toBeUndefined();
    expect(textRun(doc, 'good').link).toBe('a b.pdf');
  });
});

describe('ODT cropped pictures', () => {
  // 36 pt cut off the right side (20.179 fo:clip), of the picture at its own size
  const cut = (perMetre: number) => {
    const auto = '<style:style style:name="fr" style:family="graphic"><style:graphic-properties fo:clip="rect(0pt, 36pt, 0pt, 0pt)"/></style:style>';
    const { doc } = readOdt(odt('<text:p><draw:frame draw:style-name="fr" text:anchor-type="as-char" svg:width="36pt" svg:height="72pt"><draw:image xlink:href="Pictures/a.png"/></draw:frame></text:p>', { auto, picture: png(perMetre) }));
    const o = Object.values(doc.objects).find((x) => x.kind === 'picture');
    return o?.kind === 'picture' ? o.crop?.r : undefined;
  };
  it('are cut by the resolution in the picture, but not by one that cannot be right', () => {
    // 300 pixels at 300 dpi (11811 a metre) are 72 pt, so half; one pixel a metre says nothing, so 96 dpi: 225 pt
    expect(cut(11811)).toBeCloseTo(0.5, 2);
    expect(cut(1)).toBeCloseTo(36 / 225, 2);
  });
});

describe('ODT numbered headings', () => {
  // text:outline-style (16.34) numbers the headings (text:h) by their level; one with text:is-list-header has no number
  const levels = (f: string) => `<text:outline-style style:name="Outline">${[1, 2, 3].map((n) => `<text:outline-level-style text:level="${n}" style:num-format="${n < 3 ? f : ''}" style:num-suffix="${f ? '.' : ''}" text:display-levels="${n}"/>`).join('')}</text:outline-style>`;
  const h = (level: number, text: string, more = '') => `<text:h text:outline-level="${level}" ${more}>${text}</text:h>`;
  const body = h(1, 'One') + '<text:p>words</text:p>' + h(2, 'Sub') + h(2, 'Next') + h(3, 'Deep') + h(1, 'Plain', 'text:is-list-header="true"') + h(1, 'Two') + h(2, 'Again');
  const shown = (d: DocText) => { const text = d.runs.map((r) => r.text).join('').split('\n'); return listMarkers(d.paras).map((m, i) => `${m ?? ''} ${text[i]}`.trim()); };

  it('show their numbers, also after saving', async () => {
    const want = ['1. One', 'words', '1.1. Sub', '1.2. Next', 'Deep', 'Plain', '2. Two', '2.1. Again'];
    const { doc } = readOdt(odt(body, { styles: levels('1') }));
    expect(shown(doc)).toEqual(want);
    expect(doc.paras[0].style).toBe('Heading1');
    expect(shown(readOdt(await writeOdt(doc)).doc)).toEqual(want);
  });

  it('keep the numbers of the headings above them after text and tables, also after saving', async () => {
    const t = '<table:table><table:table-column/><table:table-row><table:table-cell><text:p>x</text:p></table:table-cell></table:table-row></table:table>', p = '<text:p>words</text:p>';
    const all = h(1, 'One') + h(1, 'Two') + p + h(2, 'Sub') + p + h(2, 'Next') + t + h(2, 'Last') + h(2, 'More') + h(1, 'Three') + h(2, 'New') + p + h(2, 'End');
    const want = ['1. One', '2. Two', 'words', '2.1. Sub', 'words', '2.2. Next', '￼', '2.3. Last', '2.4. More', '3. Three', '3.1. New', 'words', '3.2. End'];
    const { doc } = readOdt(odt(all, { styles: levels('1') }));
    expect(shown(doc)).toEqual(want);
    expect(shown(readOdt(await writeOdt(doc)).doc)).toEqual(want);
  });

  it('count from one again under a heading whose level has no number, and leave that level out', () => {
    const some = '<text:outline-style style:name="Outline"><text:outline-level-style text:level="1" style:num-format="" style:num-suffix="."/><text:outline-level-style text:level="2" style:num-format="1" style:num-suffix="." text:display-levels="2"/></text:outline-style>';
    expect(shown(readOdt(odt(h(1, 'A') + h(2, 's') + h(2, 't') + h(1, 'B') + h(2, 'u'), { styles: some })).doc)).toEqual(['A', '1. s', '2. t', 'B', '1. u']);
  });

  it('leave out a heading whose style is in no list, and count one in a table cell', () => {
    const none = '<style:style style:name="Free" style:family="paragraph" style:list-style-name=""/>';
    const { doc } = readOdt(odt(h(1, 'A') + h(1, 'B', 'text:style-name="Free"') + `<table:table><table:table-column/><table:table-row><table:table-cell>${h(1, 'C')}</table:table-cell></table:table-row></table:table>` + h(1, 'D'), { styles: levels('1') + none }));
    expect(shown(doc)).toEqual(['1. A', 'B', '￼', '3. D']);
    expect(tableOf(doc).rows[0][0].paras?.[0].startAt).toBe(2);
  });

  it('have none where the file’s headings are not numbered', () => {
    expect(readOdt(odt(body, { styles: levels('') })).doc.paras.some((p) => p.list)).toBe(false);
  });
});

describe('ODT list after a table', () => {
  it('goes on counting', async () => {
    const d: DocText = { ...docOf(table()), runs: [{ ...N, text: 'a\nb\n' }, { ...N, obj: 1, text: '￼' }, { ...N, text: '\nc' }], paras: [{ list: 'number' }, { list: 'number' }, {}, { list: 'number' }] };
    const before = listMarkers(d.paras);
    expect(listMarkers(readOdt(await writeOdt(d)).doc.paras)).toEqual(before);
  });
});
