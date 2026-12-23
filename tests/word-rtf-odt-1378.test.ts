// @vitest-environment jsdom
// Word, RTF and OpenDocument files (coordinators #1378). Every file read here is built here; the text is made up
// (no source needed: these are file formats, not chemistry).
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { newDocument, objectRun, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { Doc, type TableData } from '../src/model';
import { POINTS } from '../src/editor/arrange';
import { newDiagram, putDiagram } from '../src/design/diagrams';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { ODT_TABLES_NOTE, readOdt, writeOdt } from '../src/io/odt';
import { fromDataUrl, imageSize } from '../src/render/images';
import { setColumnAlign } from '../src/table';

const PNG = new Uint8Array([137, 80, 78, 71]);
const deps: DocxDeps = { async picture() { return { png: PNG, x: 0, y: 0, w: 100, h: 50 }; } };
const MAIN = 'word/document.xml', RELS = 'word/_rels/document.xml.rels';

/** A document of one object. */
function one(o: DocObject): DocText {
  const d = newDocument();
  return { ...d, runs: [objectRun(1, runStyleOf(d.styles.Normal))], paras: [{}], objects: { 1: o } };
}
const objects = (d: DocText) => Object.values(d.objects);
const plain = (d: DocText) => d.runs.map((r) => r.text).join('');
const hex = (b: Uint8Array) => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');
const rtf = (body: string) => readRtf(strToU8(`{\\rtf1\\ansi ${body}}`));

/** A packed DIB (a BITMAPINFOHEADER and its pixels, with no BMP file header: [MS-WMF] 2.2.2.9) of one 24-bit pixel. */
function dib(): Uint8Array {
  const b = new Uint8Array(44);
  b.set([40, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 24]);
  b.set([10, 20, 30], 40);
  return b;
}
/** A Word file whose one picture is these bytes, under this extension. */
async function docxPicture(ext: string, bytes: Uint8Array): Promise<Uint8Array> {
  const files = unzipSync(await writeDocx(one({ kind: 'picture', src: 'data:image/png;base64,iVBORw==', w: 10, h: 20 }), deps));
  const png = Object.keys(files).find((p) => p.startsWith('word/media/'))!;
  delete files[png];
  files[png.replace(/png$/, ext)] = bytes;
  files[RELS] = strToU8(strFromU8(files[RELS]).replace('.png"', `.${ext}"`));
  return zipSync(files);
}

describe('pictures in Word files (#1378)', () => {
  it('keeps a picture of a kind that can\'t be shown (HEIC, HD Photo, a compressed metafile), under its own extension and type, and says so', async () => {
    const kinds: [string, Uint8Array, RegExp][] = [
      ['heic', strToU8('0000ftypheic'), /image\/heic/],
      ['wdp', new Uint8Array([0x49, 0x49, 0xbc, 1, 8, 0, 0, 0]), /image\//],
      ['emz', new Uint8Array([31, 139, 8, 0, 0, 0, 0, 0, 0, 3]), /image\/x-emz/],
      ['wmz', new Uint8Array([31, 139, 8, 0, 0, 0, 0, 0, 0, 3]), /image\/x-wmz/],
    ];
    for (const [ext, bytes, type] of kinds) {
      const { doc, warnings } = await readDocx(await docxPicture(ext, bytes));
      expect(objects(doc).map((o) => o.kind), ext).toEqual(['picture']);
      expect(warnings.join(' '), ext).toContain('kept');
      const saved = unzipSync(await writeDocx(doc, deps));
      const path = Object.keys(saved).find((p) => p.endsWith(`.${ext}`))!;
      expect([...saved[path]], ext).toEqual([...bytes]);
      const types = strFromU8(saved['[Content_Types].xml']);
      expect(types.split('<').find((t) => t.includes(`"/${path}"`) || t.includes(`Extension="${ext}"`)), ext).toMatch(type);
    }
  });

  it('saves back a picture of an unknown kind whose part has a name of another kind (.bin), as it says it does', async () => {
    const files = unzipSync(await docxPicture('bin', new Uint8Array([1, 2, 3, 4])));
    const types = '[Content_Types].xml', path = Object.keys(files).find((p) => p.startsWith('word/media/'))!;
    files[types] = strToU8(strFromU8(files[types]).replace('</Types>', `<Override PartName="/${path}" ContentType="image/x-thing"/></Types>`));
    const { doc, warnings } = await readDocx(zipSync(files));
    expect(warnings.join(' ')).toContain('kept');
    const said: string[] = [], saved = unzipSync(await writeDocx(doc, { ...deps, warn: (w) => said.push(w) }));
    expect(Object.keys(saved).filter((p) => p.startsWith('word/media/')).map((p) => [...saved[p]])).toEqual([[1, 2, 3, 4]]);
    expect(said).toEqual([]);
  });

  it('takes a picture named .emz that is no compressed file by its own type', async () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const files = unzipSync(await docxPicture('emz', png));
    const types = '[Content_Types].xml', path = Object.keys(files).find((p) => p.startsWith('word/media/'))!;
    files[types] = strToU8(strFromU8(files[types]).replace('</Types>', `<Override PartName="/${path}" ContentType="image/png"/></Types>`));
    const o = objects((await readDocx(zipSync(files))).doc)[0];
    expect(o.kind === 'picture' && fromDataUrl(o.src).mime).toBe('image/png');
  });

  it('shows a bitmap with no BMP file header (.dib) as the BMP file it is the body of', async () => {
    const { doc } = await readDocx(await docxPicture('dib', dib()));
    const o = objects(doc)[0];
    if (o?.kind !== 'picture') throw new Error('no picture');
    const { mime, bytes } = fromDataUrl(o.src);
    expect(mime).toBe('image/bmp');
    // ("BM", then the pixels start at 14 + 40: [MS-WMF] 2.2.2.9 and the BITMAPFILEHEADER structure)
    expect([bytes[0], bytes[1], bytes[10]]).toEqual([0x42, 0x4d, 54]);
    expect(bytes.subarray(14)).toEqual(dib());
    expect(imageSize(bytes, mime)).toEqual({ w: 1, h: 1 });
  });
});

describe('drawings in Word files (#1378)', () => {
  it('writes the links in a diagram\'s shapes', async () => {
    const d = new Doc();
    d.edit('Diagram', () => putDiagram(d, POINTS, newDiagram('process', 'First\nSecond'), { x: 0, y: 0 }));
    const contents = d.contents();
    contents.shapes.find((s) => s.text?.runs.some((r) => r.text === 'First'))!.text!.runs[0].link = 'https://example.org/';
    const files = unzipSync(await writeDocx(one({ kind: 'drawing', contents }), deps));
    const id = /<Relationship [^>]*https:\/\/example\.org\/[^>]*>/.exec(strFromU8(files[RELS]))?.[0].match(/ Id="([^"]+)"/)?.[1];
    expect(id).toBeTruthy();
    expect(strFromU8(files[MAIN])).toContain(`<w:hyperlink r:id="${id}"`);
  });

  it('keeps a drawing that came from a ChemDraw object an object when it is turned, and saves a flipped one as a picture of what it shows', async () => {
    const t = one({ kind: 'drawing', contents: new Doc().contents(), ole: 'ChemDraw.Document.6.0', rot: 30 });
    const files = unzipSync(await writeDocx(t, { ...deps, cdx: () => new Uint8Array([1, 2, 3]) }));
    const xml = strFromU8(files[MAIN]);
    expect(xml).toContain('<o:OLEObject');
    // (VML: ECMA-376 Part 4, the shape's style: rotation in degrees)
    expect(xml).toMatch(/<v:shape [^>]*rotation:30/);
    // (the object would hold the drawing as it was before the flip: with wedge bonds, the other enantiomer)
    for (const flip of [{ flipH: true }, { flipV: true }]) {
      const f = one({ kind: 'drawing', contents: new Doc().contents(), ole: 'ChemDraw.Document.6.0', ...flip });
      const out = strFromU8(unzipSync(await writeDocx(f, { ...deps, cdx: () => new Uint8Array([1, 2, 3]) }))[MAIN]);
      expect(out).not.toContain('<o:OLEObject');
      expect(out).toMatch(/flip[HV]="1"/);
    }
  });
});

describe('a table of contents in a Word file that lists more than headings 1 to 3 (#1378)', () => {
  const p = (text: string, style = '') => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${text}</w:p>`;
  const r = (t: string) => `<w:r>${t}</w:r>`, tx = (t: string) => r(`<w:t>${t}</w:t>`), ch = (k: string) => r(`<w:fldChar w:fldCharType="${k}"/>`);
  /** A Word file of a contents with this field code and these lines, over two headings and a paragraph. */
  async function file(code: string, lines: string[]): Promise<Uint8Array> {
    const d = newDocument();
    const files = unzipSync(await writeDocx({ ...d, runs: [{ ...runStyleOf(d.styles.Heading1), text: 'Opening\nResults' }], paras: [{ style: 'Heading1' }, { style: 'Heading1' }] }, deps));
    const rows = lines.map((l, i) => p(`${i ? '' : ch('begin') + r(`<w:instrText xml:space="preserve"> ${code} </w:instrText>`) + ch('separate')}${tx(l)}${r('<w:tab/>')}${tx('2')}${i === lines.length - 1 ? ch('end') : ''}`)).join('');
    files[MAIN] = strToU8(strFromU8(files[MAIN]).replace('<w:body>', `<w:body>${rows}`));
    return zipSync(files);
  }
  const kinds = async (code: string, lines: string[]) => {
    const { doc, warnings } = await readDocx(await file(code, lines));
    return { toc: objects(doc).some((o) => o.kind === 'toc'), text: plain(doc), said: warnings.some((w) => w.includes('table of contents')) };
  };

  it.each([['TOC \\f \\h', ['Opening', 'A marked entry']], ['TOC \\o "1-3" \\t "Box Title,1"', ['Opening', 'A box']], ['TOC \\o "1-5"', ['Opening', 'A fourth level']], ['TOC \\o "1-3" \\b Part', ['Opening']]])('keeps the lines of %s, and says so', async (code, lines) => {
    const got = await kinds(code, lines);
    expect(got).toMatchObject({ toc: false, said: true });
    for (const l of lines) expect(got.text).toContain(`${l}\t2`);
  });

  it('is live when all its lines are headings, or it asks for headings 1 to 3 alone (which may have changed since Word last updated it)', async () => {
    for (const [code, lines] of [['TOC \\o "1-5" \\h', ['Opening', 'Results']], ['TOC \\o "1-3" \\h \\z \\u', ['An old heading']]] as [string, string[]][]) {
      const got = await kinds(code, lines);
      expect(got, code).toMatchObject({ toc: true, said: false });
      expect(got.text).not.toContain('old heading');
    }
  });
});

describe('list bullets outside the bullet library (#1378)', () => {
  const list = (bullet: string): DocText => { const d = newDocument(); return { ...d, runs: [{ ...runStyleOf(d.styles.Normal), text: 'First\nSecond' }], paras: [{ list: 'bullet', bullet }, { list: 'bullet', bullet }] }; };
  const bullets = (d: DocText) => d.paras.map((p) => p.bullet);

  it('are kept through Word, RTF and OpenDocument files', async () => {
    expect(bullets((await readDocx(await writeDocx(list('→'), deps))).doc)).toEqual(['→', '→']);
    expect(bullets(readRtf(await writeRtf(list('→'), deps)).doc)).toEqual(['→', '→']);
    expect(bullets(readOdt(await writeOdt(list('→'), deps)).doc)).toEqual(['→', '→']);
  });

  it('are the signs a symbol font shows, and the usual one where the sign is not known (never its letter)', () => {
    const file = (code: string) => rtf(`{\\fonttbl{\\f0 Arial;}{\\f3\\fcharset2 Wingdings;}}{\\*\\listtable{\\list{\\listlevel\\levelnfc23{\\leveltext\\'01\\'${code};}{\\levelnumbers;}\\f3}\\listid7}}{\\*\\listoverridetable{\\listoverride\\listid7\\listoverridecount0\\ls1}}\\pard\\ls1\\f0 One\\par`).doc;
    expect(bullets(file('a7'))[0]).toBe('■');
    const other = file('4a');
    expect(other.paras[0].list).toBe('bullet');
    expect(other.paras[0].bullet).toBeUndefined();
  });
});

describe('RTF files (#1378)', () => {
  // (a Windows metafile of one META_STRETCHDIB record, [MS-WMF] 2.3.1.6, and its META_EOF)
  function wmf(flags = 0): Uint8Array {
    const b = new Uint8Array(18 + 28 + 44 + 6);
    b.set([1, 0, 9, 0, 0, 3, 48]);
    b.set([36, 0, 0, 0, 0x43, 0x0f, 0x20, 0, 0xcc, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1], 18);
    b.set(dib(), 46);
    b[90] = 3;
    b[27] = flags;
    return b;
  }
  // (an enhanced metafile's header record, [MS-EMF] 2.3.4.2: EMR_HEADER, bounds and frame, " EMF")
  function emf(): Uint8Array {
    const b = new Uint8Array(108), v = new DataView(b.buffer);
    [1, 88, 0, 0, 9, 9, 0, 0, 2540, 2540].forEach((n, i) => v.setUint32(i * 4, n, true));
    v.setUint32(40, 0x464d4520, true); v.setUint32(44, 0x10000, true); v.setUint32(48, 108, true); v.setUint32(52, 2, true);
    [100, 100, 25, 25].forEach((n, i) => v.setUint32(72 + i * 4, n, true));
    [14, 20, 0, 0, 20].forEach((n, i) => v.setUint32(88 + i * 4, n, true));
    return b;
  }

  it('reads pictures saved as metafiles and as Windows bitmaps', () => {
    const pict = (data: string) => rtf(`{\\pict\\picw26\\pich26\\picwgoal300\\pichgoal300${data}}\\par`);
    const cases: [string, string][] = [
      [`\\emfblip ${hex(emf())}`, 'image/x-emf'],
      [`\\wmetafile8 ${hex(wmf())}`, 'image/bmp'],
      // (the same copy with CAPTUREBLT, 0x40000000, beside the operation: BitBlt in the Windows API)
      [`\\wmetafile8 ${hex(wmf(0x40))}`, 'image/bmp'],
      ['\\wbitmap0\\wbmbitspixel24\\wbmplanes1\\wbmwidthbytes80 ' + '0a141e'.repeat(26 * 26).replace(/(.{156})/g, '$10000'), 'image/bmp'],
    ];
    for (const [data, type] of cases) {
      const { doc } = pict(data);
      const o = objects(doc)[0];
      expect(o, type).toMatchObject({ kind: 'picture', w: 15, h: 15 });
      if (o.kind === 'picture') expect(fromDataUrl(o.src).mime).toBe(type);
    }
  });

  it('says so for one that can\'t be read, and a bitmap whose bytes are not its size', () => {
    for (const data of ['\\wmetafile8 0100', '\\wbitmap0\\wbmbitspixel24\\wbmplanes1\\wbmwidthbytes80 00']) {
      const { doc, warnings } = rtf(`{\\pict\\picw26\\pich26${data}}Text\\par`);
      expect(objects(doc)).toEqual([]);
      expect(warnings.join(' ')).toContain('left out');
      expect(plain(doc)).toBe('Text');
    }
  });

  const field = (code: string, lines: string) => `{\\field{\\*\\fldinst ${code}}{\\fldrslt ${lines}}}`;
  const H1 = '\\pard\\outlinelevel0 ', P = '\\pard\\plain ';

  it('opens a table of contents, a table of figures, an index and a table of authorities as live ones, without the old lines, and saves them back', async () => {
    // (each line of theirs is a heading, a caption, an entry or a citation of the text, with a page number)
    const text = `${H1}Methods\\par ${H1}Results\\par ${P}Figure {\\field{\\*\\fldinst SEQ Figure}{\\fldrslt 1}}. Setup\\par ` +
      `Solvents{\\v{\\xe{Solvents:Water}}}{\\field{\\*\\fldinst TA \\\\l "Doe v. Roe" \\\\s "Doe" \\\\c 1}{\\fldrslt}}\\par `;
    const lists: [string, string][] = [
      ['TOC \\\\o "1-2" \\\\h', 'Methods\\tab 1\\par {\\*\\bkmkstart Gone}{\\*\\bkmkend Gone}Results\\tab 2'], ['TOC \\\\h \\\\c "Figure"', 'Figure 1. Setup\\tab 2'],
      ['INDEX \\\\c "2"', 'Solvents\\par Water, 2, 3'], ['TOA \\\\c 1', 'Cases\\par Doe v. Roe\\tab 2'],
    ];
    const { doc } = rtf(lists.map(([c, l]) => `${field(c, l)}\\par `).join('') + text + 'After\\par');
    expect(objects(doc).map((o) => o.kind)).toEqual(['toc', 'tof', 'index', 'toa', 'seq']);
    expect(objects(doc)[0]).toEqual({ kind: 'toc', levels: 2 });
    expect(objects(doc)[1]).toEqual({ kind: 'tof', name: 'Figure' });
    expect(plain(doc).split('\n').slice(4)).toEqual(['Methods', 'Results', 'Figure \uFFFC. Setup', 'Solvents', 'After']);
    expect(doc.paras[7].xe).toEqual([{ main: 'Solvents', sub: 'Water' }]);
    expect(doc.paras.some((p) => p.marks?.includes('Gone'))).toBe(false);
    const again = readRtf(await writeRtf(doc)).doc;
    expect(objects(again)).toEqual(objects(doc));
  });

  it('keeps the lines of a contents or index that lists more than the headings, captions or entries read', () => {
    const lists: [string, string][] = [
      // (Word's field codes: TOC \\f lists TC entries, \\t paragraphs of other styles, \\o levels, \\b a part of the text; INDEX \\f entries of one kind)
      ['TOC \\\\f \\\\h', 'By hand\\tab 1'], ['TOC \\\\t "My Style,1"', 'Styled\\tab 1'], ['TOC \\\\o "1-4"', 'Methods\\tab 1\\par Fourth level\\tab 2'],
      ['TOC \\\\b Part \\\\o "1-3"', 'Methods\\tab 1'], ['INDEX \\\\c "1"', 'Unmarked, 1'], ['INDEX \\\\f "a"', 'Water, 1'], ['TOC \\\\c "Figure"', 'Figure 1. Typed\\tab 1'],
    ];
    for (const [code, lines] of lists) {
      const { doc } = rtf(`${field(code, `${lines}\\par `)}${H1}Methods\\par ${P}Water{\\xe Water}\\par`);
      expect(objects(doc), code).toEqual([]);
      for (const line of lines.split('\\par ')) expect(plain(doc).split('\n'), code).toContain(line.replace('\\tab ', '\t'));
      // (and the entry is no text of the paragraph it marks)
      expect(plain(doc), code).toMatch(/\nWater$/);
    }
  });

  it('keeps the paragraph after a contents or index apart from it, with its style, and one that starts in a line of text as its lines, once', () => {
    const { doc } = rtf(`${field('TOC \\\\o "1-3"', 'Methods\\tab 1\\par ')}{\\*\\bkmkstart Here}{\\*\\bkmkend Here}${H1}\\qc Methods\\par ${P}Body\\par`);
    expect(plain(doc).split('\n')).toEqual(['\uFFFC', 'Methods', 'Body']);
    expect(doc.paras[0]).toEqual({});
    expect(doc.paras[1]).toMatchObject({ style: 'Heading1', align: 'center', marks: ['Here'] });
    const after = rtf(`\\trowd\\cellx900\\pard\\intbl Cell\\cell\\row ${P}${field('TOC \\\\o "1-3"', 'Methods\\tab 1\\par ')}${H1}Methods\\par`).doc;
    expect(objects(after).map((o) => o.kind)).toEqual(['table', 'toc']);
    expect(plain(after).split('\n')).toEqual(['\uFFFC', '\uFFFC', 'Methods']);
    const mid = rtf(`Intro ${field('TOC \\\\o "1-3"', 'Methods\\tab 1\\par Results\\tab 2\\par ')}After\\par ${H1}Methods\\par Results\\par`).doc;
    expect(objects(mid)).toEqual([]);
    expect(plain(mid).split('\n').slice(0, 3)).toEqual(['Intro Methods\t1', 'Results\t2', 'After']);
  });

  it('reads index entries marked as RTF\'s own \\xe, with their subentry, cross-reference and page number\'s look', () => {
    const { doc } = rtf('Ice{\\v{\\xe\\bxe {\\b Water:Ice}}} and{\\xe Aqua{\\txe See Water}}{\\tc Entry} more\\par');
    expect(plain(doc)).toBe('Ice and more');
    expect(doc.paras[0].xe).toEqual([{ main: 'Water', sub: 'Ice', bold: true }, { main: 'Aqua', see: 'See Water' }]);
  });
});

describe('tables from RTF and OpenDocument files (#1378)', () => {
  it('changes a column\'s alignment with the alignment commands', async () => {
    const table: TableData = { cols: [90], head: 0, lines: 'grid', align: ['right'], rows: [[{ runs: [{ text: 'A' }] }], [{ runs: [{ text: 'B' }] }]] };
    const t = one({ kind: 'table', table });
    for (const { doc } of [readRtf(await writeRtf(t)), readOdt(await writeOdt(t))]) {
      const o = objects(doc).find((v) => v.kind === 'table');
      if (o?.kind !== 'table') throw new Error('no table');
      const left = setColumnAlign(o.table, 0, 'left');
      expect(left.align?.[0] ?? 'left').toBe('left');
      for (const row of left.rows) for (const p of row[0].paras ?? []) expect(p.align ?? 'left').toBe('left');
    }
  });
});

describe('OpenDocument files (#1378)', () => {
  const content = async (t: DocText) => strFromU8(unzipSync(await writeOdt(t))['content.xml']);
  const N = () => runStyleOf(newDocument().styles.Normal);
  /** A document of these paragraphs' texts, each in its style. */
  function doc(lines: string[], paras: DocText['paras'], extra: Partial<DocText> = {}): DocText {
    return { ...newDocument(), runs: [{ ...N(), text: lines.join('\n') }], paras, objects: {}, ...extra };
  }

  it('saves a table of contents and opens it as a live one, with no note that it was left out', async () => {
    const t = doc(['Contents', 'Methods', 'Results'], [{}, { style: 'Heading1' }, { style: 'Heading2' }]);
    t.runs = [objectRun(1, N()), { ...N(), text: '\nMethods\nResults' }];
    t.objects = { 1: { kind: 'toc', levels: 2 } };
    const warned: string[] = [];
    const bytes = await writeOdt(t, { warn: (w) => warned.push(w) });
    expect(warned).not.toContain(ODT_TABLES_NOTE);
    // (ODF 1.3 Part 3: the source says the levels, the body holds the lines as they are now)
    const xml = strFromU8(unzipSync(bytes)['content.xml']);
    const body = /<text:table-of-content [\s\S]*?<text:index-body>([\s\S]*?)<\/text:index-body>/.exec(xml)?.[1] ?? '';
    expect(body.match(/<text:p /g)).toHaveLength(2);
    expect(body).toContain('Methods');
    const back = readOdt(bytes).doc;
    expect(objects(back)).toEqual([{ kind: 'toc', levels: 2 }]);
    expect(plain(back).split('\n').slice(1)).toEqual(['Methods', 'Results']);
  });

  it('keeps a page break, a page number and a bookmark on the contents\' paragraph', async () => {
    const wants: DocText['paras'] = [{ pageBreak: true, marks: ['Top'] }, { section: { kind: 'nextPage', restart: 3 } }];
    for (const want of wants) {
      const t = doc([], [{}, want, { style: 'Heading1' }]);
      t.runs = [{ ...N(), text: 'Cover\n' }, objectRun(1, N()), { ...N(), text: '\nMethods' }];
      t.objects = { 1: { kind: 'toc', levels: 2 } };
      const back = readOdt(await writeOdt(t)).doc;
      expect(back.paras[1]).toMatchObject(want);
      expect(objects(back)).toEqual([{ kind: 'toc', levels: 2 }]);
    }
  });

  it('keeps a list\'s own numbering and bullets', async () => {
    const paras: DocText['paras'] = [{ list: 'number', scheme: 'roman' }, { list: 'number', scheme: 'legal' }, { list: 'bullet', bullet: '◆' }, { list: 'bullet' }];
    const back = readOdt(await writeOdt(doc(['One', 'Two', 'Three', 'Four'], paras))).doc;
    expect(back.paras.map((p) => p.scheme)).toEqual(['roman', 'legal', undefined, undefined]);
    expect(back.paras.map((p) => p.bullet)).toEqual([undefined, undefined, '◆', undefined]);
    // (and saved again: the same)
    expect(readOdt(await writeOdt(back)).doc.paras).toEqual(back.paras);
  });

  it('keeps caption numbers as numbers that count', async () => {
    const t = doc([], [{ style: 'Caption' }, { style: 'Caption' }]);
    t.runs = [{ ...N(), text: 'Figure ' }, objectRun(1, N()), { ...N(), text: '. First\nFigure ' }, objectRun(2, N()), { ...N(), text: '. Second' }];
    t.objects = { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'seq', name: 'Figure' } };
    const bytes = await writeOdt(t);
    const shown = [...strFromU8(unzipSync(bytes)['content.xml']).matchAll(/<text:sequence [^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(shown).toEqual(['1', '2']);
    expect(objects(readOdt(bytes).doc)).toEqual([{ kind: 'seq', name: 'Figure' }, { kind: 'seq', name: 'Figure' }]);
  });

  it('keeps caption numbers as the file shows them where counting here would give others', async () => {
    const t = doc(['Figure FIVE', 'Figure SIX', 'Table ONE'], [{}, {}, {}]);
    const files = unzipSync(await writeOdt(t));
    const seq = (name: string, n: number, f: string) => `<text:sequence text:name="${name}" text:formula="ooow:${f}" style:num-format="1">${n}</text:sequence>`;
    files['content.xml'] = strToU8(strFromU8(files['content.xml']).replace('FIVE', seq('Figure', 5, '5')).replace('SIX', seq('Figure', 6, 'Figure+1')).replace('ONE', seq('Table', 1, 'Table+1')));
    const back = readOdt(zipSync(files)).doc;
    expect(plain(back).split('\n')).toEqual(['Figure 5', 'Figure 6', 'Table \uFFFC']);
  });

  it('keeps index entries', async () => {
    const xe = [{ main: 'Solvents', sub: 'Water' }, { main: 'Yields' }];
    const bytes = await writeOdt(doc(['Text'], [{ xe }]));
    // (ODF 1.3 Part 3, 19.827 and 19.877: the first key in text:key1, the text the index shows in text:string-value)
    expect(strFromU8(unzipSync(bytes)['content.xml'])).toContain('<text:alphabetical-index-mark text:string-value="Water" text:key1="Solvents"/>');
    expect(readOdt(bytes).doc.paras[0].xe).toEqual(xe);
  });

  it('reads index entries round a word and under two keys, and leaves out a cross-reference with a note', async () => {
    const files = unzipSync(await writeOdt(doc(['Boil the WATER now'], [{}])));
    const start = (id: string, more = '') => `<text:alphabetical-index-mark-start text:id="${id}"${more}/>`, end = (id: string) => `<text:alphabetical-index-mark-end text:id="${id}"/>`;
    files['content.xml'] = strToU8(strFromU8(files['content.xml']).replace('WATER', `${start('a')}hot ${start('b', ' text:key1="Solvents"')}<text:span>wa</text:span>ter${end('a')}${end('b')}${start('c')}` +
      '<text:alphabetical-index-mark text:string-value="Ice" text:key1="Solvents" text:key2="Water"/>'));
    const back = readOdt(zipSync(files)).doc;
    expect(plain(back)).toBe('Boil the hot water now');
    expect(back.paras[0].xe).toEqual([{ main: 'hot water' }, { main: 'Solvents', sub: 'water' }, { main: 'Solvents', sub: 'Water, Ice' }]);
    const warned: string[] = [];
    const see = readOdt(await writeOdt(doc(['Text'], [{ xe: [{ main: 'Aqua', see: 'See Water' }, { main: 'Water' }] }]), { warn: (w) => warned.push(w) })).doc;
    expect(see.paras[0].xe).toEqual([{ main: 'Water' }]);
    expect(warned.join(' ')).toContain('Index entries that refer to another entry');
  });

  it('keeps the lines of a table of contents that lists more than the headings read', async () => {
    const t = doc([], [{}, { style: 'Heading1' }]);
    t.runs = [objectRun(1, N()), { ...N(), text: '\nMethods' }];
    t.objects = { 1: { kind: 'toc', levels: 3 } };
    const files = unzipSync(await writeOdt(t));
    const more = (lines: string) => { const f = { ...files }; f['content.xml'] = strToU8(strFromU8(f['content.xml']).replace('</text:index-body>', `${lines}</text:index-body>`)); return readOdt(zipSync(f)).doc; };
    const kept = more('<text:p>Marked by hand<text:tab/>2</text:p>');
    expect(objects(kept)).toEqual([]);
    expect(plain(kept)).toMatch(/^Methods\t.*\nMarked by hand\t2\nMethods$/);
    expect(objects(more('<text:p>1.<text:tab/>Methods<text:tab/>4</text:p>'))).toEqual([{ kind: 'toc', levels: 3 }]);
  });

  it('keeps the page number a table starts at, at the document\'s start and further on, with its title or without', async () => {
    for (const title of [undefined, [{ text: 'Yields' }]]) {
      const table: TableData = { cols: [90], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }]], ...(title ? { title } : {}) };
      const t = doc([], [{}, {}, { section: { kind: 'nextPage', restart: 7 } }, {}, { pageBreak: true }]);
      t.runs = [objectRun(1, N()), { ...N(), text: '\nBetween\n' }, objectRun(2, N()), { ...N(), text: '\nMore\n' }, objectRun(3, N())];
      t.objects = { 1: { kind: 'table', table }, 2: { kind: 'table', table }, 3: { kind: 'table', table } };
      t.hf = { ...t.hf, start: 4 };
      const back = readOdt(await writeOdt(t)).doc;
      expect(back.hf.start).toBe(4);
      expect(back.paras[2].section).toMatchObject({ kind: 'nextPage', restart: 7 });
      expect(back.paras.map((p) => !!p.pageBreak)).toEqual([false, false, false, false, true]);
      expect(objects(back)[0]).toMatchObject({ kind: 'table', ...(title ? { table: { title } } : {}) });
    }
  });

  it('keeps page numbers that start at 0', async () => {
    const t = doc(['One', 'Two'], [{}, { section: { kind: 'nextPage', restart: 0 } }]);
    t.hf = { ...t.hf, start: 0 };
    const back = readOdt(await writeOdt(t)).doc;
    expect(back.hf.start).toBe(0);
    expect(back.paras[1].section).toMatchObject({ restart: 0 });
  });

  it('keeps a section\'s new page with its page number, and the number the pages start at', async () => {
    const t = doc(['One', 'Two', 'Three'], [{}, { section: { kind: 'nextPage', restart: 7 } }, {}]);
    t.hf = { ...t.hf, start: 4 };
    const xml = await content(t);
    // (ODF 1.3 Part 3: a page number on a paragraph counts only where its style names a master page)
    for (const m of xml.matchAll(/<style:style [^>]*>(?=<style:paragraph-properties[^>]*style:page-number="\d+")/g)) expect(m[0]).toContain('style:master-page-name="Standard"');
    const back = readOdt(await writeOdt(t)).doc;
    expect(back.hf.start).toBe(4);
    expect(back.paras[1].section).toMatchObject({ kind: 'nextPage', restart: 7 });
    expect([back.paras[0].section, back.paras[2].section]).toEqual([undefined, undefined]);
  });

  it('reads text in CDATA sections', async () => {
    const files = unzipSync(await writeOdt(doc(['Item'], [{}])));
    files['content.xml'] = strToU8(strFromU8(files['content.xml']).replace('Item', 'An <![CDATA[item & <more>]]>'));
    expect(plain(readOdt(zipSync(files)).doc)).toBe('An item & <more>');
  });
});
