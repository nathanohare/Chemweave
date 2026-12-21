// @vitest-environment jsdom
import { it, expect } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { newDocument, objectRun, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { Doc, type TableData } from '../src/model';
import { POINTS } from '../src/editor/arrange';
import { newDiagram, putDiagram } from '../src/design/diagrams';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { wspPrint } from '../src/io/docx-write';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt, writeOdt } from '../src/io/odt';
import { CML_NS, readCml, writeCml } from '../src/io/cml';
import { fromDataUrl, imageSize, pictureDataUrl } from '../src/render/images';
import { bytesDataUrl } from '../src/sheet/sheet-objects';
import { pictureDpi } from '../src/si/compile-doc';
import { setColumnAlign } from '../src/table';
import { laidParas, lineGroups } from '../src/text/paragraphs';

const deps: DocxDeps = { async picture() { return { png: new Uint8Array([137, 80, 78, 71]), x: 0, y: 0, w: 100, h: 50 }; } };
function one(o: DocObject): DocText {
  const d = newDocument();
  return { ...d, runs: [objectRun(1, runStyleOf(d.styles.Normal))], paras: [{}], objects: { 1: o } };
}
const main = 'word/document.xml';
const rels = 'word/_rels/document.xml.rels';

it('keeps unfamiliar Word media under a part-specific type', async () => {
  const files = unzipSync(await writeDocx(one({ kind: 'picture', src: 'data:image/png;base64,AAAA', w: 10, h: 20 }), deps));
  const png = Object.keys(files).find((p) => p.startsWith('word/media/'))!;
  const bytes = strToU8('0000ftypheic');
  files[png.replace(/png$/, 'heic')] = bytes;
  delete files[png];
  files[rels] = strToU8(strFromU8(files[rels]).replace('.png', '.heic'));
  const { doc } = await readDocx(zipSync(files));
  const saved = unzipSync(await writeDocx(doc, deps));
  expect(saved[Object.keys(saved).find((p) => p.endsWith('.heic'))!]).toEqual(bytes);
  expect(strFromU8(saved['[Content_Types].xml'])).toMatch(/<Override [^>]*image\/heic/);
});

it('keeps compressed Word metafiles and rejects non-picture relationships', async () => {
  const source = unzipSync(await writeDocx(one({ kind: 'picture', src: 'data:image/png;base64,AAAA', w: 10, h: 20 }), deps));
  const png = Object.keys(source).find((p) => p.startsWith('word/media/'))!;
  const read = (target: string, bytes?: Uint8Array) => {
    const changed = strToU8(strFromU8(source[rels]).replace(png.slice(5), target));
    return readDocx(zipSync({ ...source, [rels]: changed, ...(bytes ? { ['word/' + target]: bytes } : {}) }));
  };
  for (const ext of ['emz', 'wmz']) {
    const bytes = new Uint8Array([31, 139, 8, 0, 0, 0, 0, 0, 0, 3]);
    const target = 'media/picture.' + ext;
    const { doc } = await read(target, bytes);
    const saved = unzipSync(await writeDocx(doc, deps));
    const path = Object.keys(saved).find((p) => p.endsWith('.' + ext))!;
    expect(saved[path]).toEqual(bytes);
    expect(strFromU8(saved['[Content_Types].xml'])).toContain(`PartName="/${path}" ContentType="image/x-${ext}"`);
    expect(bytesDataUrl(bytes, target)).toMatch(/^data:image\/x-[ew]mz;/);
  }
  const { doc, warnings } = await read('styles.xml');
  expect(Object.values(doc.objects).some((o) => o.kind === 'picture')).toBe(false);
  expect(warnings.join(' ')).toMatch(/pictures were left out/i);
  expect(warnings.join(' ')).not.toContain('original files were kept');
});

function dib() {
  const b = new Uint8Array(44);
  b.set([40, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 24]);
  return b;
}
it('makes a BMP file from packed Office bitmap bits exactly once', () => {
  const url = pictureDataUrl(dib(), 'image/bmp', undefined);
  expect(bytesDataUrl(dib(), 'photo.dib')).toBe(url);
  const file = fromDataUrl(url).bytes;
  expect([...file.slice(0, 2)]).toEqual([66, 77]);
  expect(imageSize(dib(), 'image/bmp')).toEqual({ w: 1, h: 1 });
  expect(pictureDataUrl(file, 'image/bmp', undefined)).toBe(url);
});

it('converts BMPs with a pixel gap to PNG and keeps packed DIBs in RTF', async () => {
  for (const gap of [0, 4]) {
    const file = new Uint8Array(14 + 44 + gap);
    file.set([66, 77]);
    file[2] = file.length;
    file[10] = 54 + gap;
    file.set(dib(), 14);
    file.set([10, 20, 30, 0], 54 + gap);
    const t = one({ kind: 'picture', src: pictureDataUrl(file, 'image/bmp', undefined), w: 10, h: 10 });
    let converted: Uint8Array | undefined;
    const rtf = strFromU8(await writeRtf(t, {
      async pictureToPng(bytes) { converted = bytes; return new Uint8Array([137, 80, 78, 71]); },
    }));
    expect(converted).toEqual(gap ? file : undefined);
    expect(rtf).toContain(gap ? '\\pngblip' : '\\dibitmap0');
  }
});

it('reads single-bitmap WMFs and Windows bitmap rows in RTF', () => {
  const wmf = new Uint8Array(18 + 28 + 44 + 6);
  wmf.set([1, 0, 9, 0, 0, 3, 48]);
  wmf.set([36, 0, 0, 0, 0x43, 15, 32, 0, 204, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1], 18);
  wmf.set(dib(), 46);
  wmf[90] = 3;
  const hex = Array.from(wmf, (b) => b.toString(16).padStart(2, '0')).join('');
  for (const data of ['\\wmetafile8 ' + hex, '\\wbitmap0\\wbmbitspixel24\\wbmplanes1\\wbmwidthbytes4 00000000']) {
    const { doc } = readRtf(strToU8('{\\rtf1{\\pict\\picw1\\pich1' + data + '}\\par}'));
    expect(Object.values(doc.objects)[0]).toMatchObject({ kind: 'picture', src: expect.stringMatching(/^data:image\/bmp/) });
  }
});

it('rebuilds live RTF fields without duplicating cached lines', async () => {
  const fields = ['TOC \\\\o "1-2"', 'TOC \\\\c "Figure"', 'INDEX', 'TOA'];
  const rtf = fields.map((f) => '{\\field{\\*\\fldinst ' + f + '}{\\fldrslt old\\par result}}\\par').join('');
  const { doc } = readRtf(strToU8('{\\rtf1 ' + rtf + '}'));
  expect(Object.values(doc.objects).map((o) => o.kind)).toEqual(['toc', 'tof', 'index', 'toa']);
  expect(doc.runs.map((r) => r.text).join('')).not.toContain('old');
  expect(strFromU8(await writeRtf(doc))).toContain('TOC');
});

const exampleTable = (): TableData => ({ cols: [60], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'Cell' }] }]] });

it('anchors Word point comments after a soft break before block objects', async () => {
  const contents = new Doc().contents();
  contents.shapes.push({ id: 1, kind: 'table', x1: 0, y1: 0, x2: 60, y2: 30, table: exampleTable() });
  const blocks: DocObject[] = [
    { kind: 'table', table: exampleTable() }, { kind: 'drawing', contents }, { kind: 'toc', levels: 2 },
    { kind: 'index' }, { kind: 'toa', cat: 1 }, { kind: 'tof', name: 'Figure' }, { kind: 'bib' },
  ];
  for (const block of blocks) {
    const t = one(block);
    t.runs.unshift({ text: 'A', cmt: '0' }, { text: '\n' });
    t.paras = [{}, { soft: true }];
    t.comments = { 0: { author: 'Researcher', date: '2026-01-01T00:00:00Z', text: 'Check this', point: 'after', afterBreaks: 1 } };
    const xml = strFromU8(unzipSync(await writeDocx(t, deps))[main]);
    for (const tag of ['commentRangeStart', 'commentRangeEnd', 'commentReference']) {
      expect(xml.split(`<w:${tag} w:id="0"/>`), block.kind).toHaveLength(2);
    }
  }
});

it('uses the same soft line rules for layout and export', () => {
  const ps = [{ spaceAfter: 6, wpx: '{"keep":"one"}' }, { soft: true, spaceAfter: 6, wpx: '{"keep":"two"}' }];
  expect(lineGroups(ps)).toEqual([[0], [1]]);
  expect(laidParas(ps)[0].spaceAfter).toBe(6);
  ps[1].wpx = '{"keep":"one","num":"1"}';
  expect(lineGroups(ps)).toEqual([[0, 1]]);
  expect(laidParas(ps)[0].spaceAfter).toBe(0);
});

it('uses the column majority and preserves cell exceptions in RTF and ODT', async () => {
  const table: TableData = { cols: [90], head: 0, lines: 'grid', align: ['right'],
    rows: [[{ runs: [{ text: 'A' }] }], [{ runs: [{ text: 'B' }] }], [{ align: 'center', runs: [{ text: 'C' }] }]] };
  const t = one({ kind: 'table', table });
  for (const { doc } of [readRtf(await writeRtf(t)), readOdt(await writeOdt(t))]) {
    const o = Object.values(doc.objects).find((v) => v.kind === 'table');
    expect(o).toMatchObject({ table: { align: ['right'] } });
    expect(o?.kind === 'table' && o.table.rows[2][0].align).toBe('center');
    if (o?.kind === 'table') {
      const changed = setColumnAlign(o.table, 0, 'left');
      expect(changed.rows[2][0].paras?.[0].align).toBeUndefined();
      expect(changed.rows[2][0].align).toBeUndefined();
    }
  }
});

it('keeps default and custom ODT list indentation on a second save', async () => {
  const t = newDocument();
  t.runs = [{ text: 'First\nNested\nCustom\nNumbered' }];
  t.paras = [
    { list: 'bullet' }, { list: 'bullet', level: 1 },
    { list: 'bullet', level: 1, bullet: '◆' }, { list: 'number', scheme: 'roman' },
  ];
  const { doc } = readOdt(await writeOdt(t));
  const files = unzipSync(await writeOdt(doc));
  const body = strFromU8(files['content.xml']);
  expect(body.match(/<text:list text:style-name="Bullets">/g)).toHaveLength(2);
  const styles = new DOMParser().parseFromString(strFromU8(files['styles.xml']), 'application/xml');
  const custom = [...styles.getElementsByTagName('text:list-style')].filter((s) => /^List\d+$/.test(s.getAttribute('style:name') ?? ''));
  expect(custom).toHaveLength(2);
  for (const style of custom) {
    const levels = [...style.children];
    expect(levels).toHaveLength(9);
    levels.forEach((lv, i) => {
      const a = lv.getElementsByTagName('style:list-level-label-alignment')[0];
      expect(a?.getAttribute('fo:margin-left')).toBe(`${18 * (i + 1)}pt`);
      expect(a?.getAttribute('text:list-tab-stop-position')).toBe(`${18 * (i + 1)}pt`);
      expect(a?.getAttribute('fo:text-indent')).toBe('-18pt');
    });
  }
  expect(doc.paras[2].bullet).toBe('◆');
});

it('keeps ODT fields, section starts, list styles and CDATA', async () => {
  const t = one({ kind: 'toc', levels: 2 });
  t.hf.start = 4;
  t.objects[2] = { kind: 'seq', name: 'Figure' };
  t.runs.push({ text: '\nExample\nItem\n' }, objectRun(2, runStyleOf(t.styles.Normal)));
  t.paras.push({ style: 'Heading1', xe: [{ main: 'Topic', sub: 'Part' }] }, { list: 'number', scheme: 'roman' }, { section: { kind: 'nextPage', restart: 7 } });
  const files = unzipSync(await writeOdt(t));
  const xml = strFromU8(files['content.xml']);
  expect(xml).toContain('<text:table-of-content ');
  expect(xml).toContain('<text:sequence ');
  files['content.xml'] = strToU8(xml.replace('Item', '<![CDATA[Item & more]]>'));
  const { doc } = readOdt(zipSync(files));
  expect(doc.hf.start).toBe(4);
  expect(doc.runs.map((r) => r.text).join('')).toContain('Item & more');
  expect(doc.paras[1].xe).toEqual([{ main: 'Topic', sub: 'Part' }]);
  expect(doc.paras[2].scheme).toBe('roman');
  expect(doc.paras[3].section).toMatchObject({ kind: 'nextPage', restart: 7 });
  expect(Object.values(doc.objects)).toEqual(expect.arrayContaining([{ kind: 'seq', name: 'Figure' }, { kind: 'toc', levels: 2 }]));
});

it('keeps ODT section page breaks and restarts on tables and contents', async () => {
  const blocks: DocObject[] = [{ kind: 'table', table: exampleTable() }, { kind: 'toc', levels: 2 }];
  for (const block of blocks) {
    const t = one(block);
    t.runs.unshift({ text: 'Before\n' });
    t.paras = [{}, { section: { kind: 'nextPage', restart: 7 } }];
    const bytes = await writeOdt(t);
    const xml = strFromU8(unzipSync(bytes)['content.xml']);
    expect(xml).toContain('fo:break-before="page"');
    expect(xml).toContain('style:page-number="7"');
    const { doc } = readOdt(bytes);
    expect(doc.paras).toHaveLength(2);
    expect(doc.paras[1].section).toMatchObject({ kind: 'nextPage', restart: 7 });
    expect(Object.values(doc.objects)[0].kind).toBe(block.kind);
  }
});

it('reports only the applicable ODT generated-list warning', async () => {
  const warnings = async (o: DocObject) => {
    const notes: string[] = [];
    await writeOdt(one(o), { warn: (s) => notes.push(s) });
    return notes.join(' ');
  };
  const toc = await warnings({ kind: 'toc', levels: 2 });
  expect(toc).toMatch(/update the table of contents/i);
  expect(toc).not.toContain('.docx');
  const lists: DocObject[] = [{ kind: 'tof', name: 'Figure' }, { kind: 'index' }, { kind: 'toa', cat: 1 }];
  for (const list of lists) {
    const notes = await warnings(list);
    expect(notes).toContain('.docx');
    expect(notes).not.toMatch(/table of contents/i);
  }
});

it('ignores placeholder JPEG density in both JFIF units', () => {
  for (const unit of [1, 2]) {
    const header = (n: number) => new Uint8Array([255, 216, 255, 224, 0, 16,
      74, 70, 73, 70, 0, 1, 2, unit, 0, n, 0, n, 0, 0, 255, 217]);
    expect(pictureDpi(header(1), 'image/jpeg')).toBeNull();
    expect(pictureDpi(header(100), 'image/jpeg')).toBeCloseTo(unit === 1 ? 100 : 254);
  }
});

it('rejects zero PNG density and bounds Exif rationals to their APP1 segment', () => {
  const png = new Uint8Array(29);
  png.set([0, 0, 0, 9, 112, 72, 89, 115], 8);
  png[24] = 1;
  expect(pictureDpi(png, 'image/png')).toBeNull();
  const jpg = new Uint8Array(91);
  jpg.set([255, 216, 255, 225, 0, 72, 69, 120, 105, 102, 0, 0, 73, 73, 42, 0, 8]);
  jpg[20] = 3;
  jpg.set([26, 1, 5, 0, 1, 0, 0, 0, 48], 22);
  jpg.set([27, 1, 5, 0, 1, 0, 0, 0, 56], 34);
  jpg.set([40, 1, 3, 0, 1, 0, 0, 0, 2], 46);
  jpg.set([44, 1, 0, 0, 1, 0, 0, 0, 150, 0, 0, 0, 1, 0, 0, 0, 255, 217], 60);
  jpg.set([255, 192, 0, 11, 8, 0, 150, 1, 44, 1, 1, 17, 0, 255, 217], 76);
  const ns = 'urn:oasis:names:tc:opendocument:xmlns:';
  const content = `<office:document-content xmlns:office="${ns}office:1.0" xmlns:style="${ns}style:1.0" xmlns:text="${ns}text:1.0"
    xmlns:draw="${ns}drawing:1.0" xmlns:fo="${ns}xsl-fo-compatible:1.0" xmlns:svg="${ns}svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink">
    <office:automatic-styles><style:style style:name="Crop" style:family="graphic"><style:graphic-properties fo:clip="rect(18pt, 0pt, 0pt, 18pt)"/></style:style></office:automatic-styles>
    <office:body><office:text><text:p><draw:frame draw:style-name="Crop" svg:width="54pt" svg:height="54pt"><draw:image xlink:href="Pictures/a.jpg"/></draw:frame></text:p></office:text></office:body></office:document-content>`;
  const { doc } = readOdt(zipSync({ 'content.xml': strToU8(content), 'Pictures/a.jpg': jpg }));
  expect(Object.values(doc.objects)[0]).toMatchObject({ crop: { t: 0.25, l: 0.25 } });
  expect(pictureDpi(jpg, 'image/jpeg')).toBe(300);
  jpg[30] = 64;
  expect(pictureDpi(jpg, 'image/jpeg')).toBeNull();
});

it('keeps only a complete nearby salt name in either CML representation', () => {
  // PubChem CID 5234, sodium chloride, [Na+].[Cl-]. Coordinates are arbitrary drawing positions.
  const a = '<atom id="a" elementType="Na" formalCharge="1" x2="0" y2="0"/>';
  const b = '<atom id="b" elementType="Cl" formalCharge="-1" x2="20" y2="0"/>';
  const part = (x: string) => '<molecule><atomArray>' + x + '</atomArray></molecule>';
  for (const body of ['<atomArray>' + a + b + '</atomArray>', part(a) + part(b)]) {
    const old = '<cml xmlns="' + CML_NS + '"><molecule><name>Example salt</name>' + body + '</molecule></cml>';
    const c = readCml(old)!;
    expect(writeCml(c, 'example', old)).toContain('Example salt');
    c.atoms[1].x += 100;
    expect(writeCml(c, 'example', old)).not.toContain('Example salt');
    c.atoms.pop();
    expect(writeCml(c, 'example', old)).not.toContain('Example salt');
  }
});

it('writes a diagram hyperlink into the document relationships', async () => {
  const d = new Doc();
  d.edit('Diagram', () => putDiagram(d, POINTS, newDiagram('process', 'First\nSecond'), { x: 0, y: 0 }));
  const contents = d.contents();
  const run = contents.shapes.find((s) => s.text?.runs.some((r) => r.text === 'First'))!.text!.runs[0];
  run.link = 'https://example.org/';
  const files = unzipSync(await writeDocx(one({ kind: 'drawing', contents }), deps));
  expect(strFromU8(files[main])).toContain('<w:hyperlink ');
  expect(strFromU8(files[rels])).toContain('https://example.org/');
});

it('compares scaled custom paths and resolved theme colors while detecting edits', () => {
  const shape = (n: number, x: number, color: string) => new DOMParser().parseFromString(
    '<wsp><spPr><custGeom><pathLst><path w="' + n + '" h="' + n + '" fill="norm"><moveTo><pt x="' + x + '" y="0"/></moveTo></path></pathLst></custGeom><solidFill>' + color + '</solidFill></spPr></wsp>', 'application/xml').documentElement;
  const original = wspPrint(shape(10, 5, '<srgbClr val="112233"/>'));
  expect(wspPrint(shape(20, 10, '<schemeClr val="accent1"/>'), () => '#112233')).toBe(original);
  expect(wspPrint(shape(20, 11, '<srgbClr val="112233"/>'))).not.toBe(original);
});

it('keeps the OLE part and applies the transform to its VML preview', async () => {
  const t = one({ kind: 'drawing', contents: new Doc().contents(), ole: 'ChemDraw.Document.6.0', rot: 30, flipH: true });
  const files = unzipSync(await writeDocx(t, { ...deps, cdx: () => new Uint8Array([1, 2, 3]) }));
  const xml = strFromU8(files[main]);
  expect(xml).toContain('<o:OLEObject');
  expect(xml).toContain('rotation:30');
  expect(xml).toContain('flip:x');
});

it('reads the native table when Word changes paragraph and cell layout', async () => {
  const table: TableData = { cols: [60, 60], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }]] };
  const contents = new Doc().contents();
  contents.shapes.push({ id: 1, kind: 'table', x1: 0, y1: 0, x2: 120, y2: 40, table });
  const files = unzipSync(await writeDocx(one({ kind: 'drawing', contents }), deps));
  files[main] = strToU8(strFromU8(files[main]).replace('<w:tcPr>', '<w:tcPr><w:vAlign w:val="bottom"/>')
    .replace('w:left="0" w:firstLine="0"', 'w:left="360" w:firstLine="0"').replace('>B</w:t>', '>C</w:t>'));
  const { doc } = await readDocx(zipSync(files));
  const o = Object.values(doc.objects).find((v) => v.kind === 'table');
  expect(o?.kind === 'table' && o.table.rows[0][0]).toMatchObject({ valign: 'bottom', paras: [{ indent: 18 }] });
});
