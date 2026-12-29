// @vitest-environment jsdom
//
// Word and Rich Text files, styles, figures and the Linked SI panel: what a save, a style change or a slow answer used to
// lose or put in the wrong place. The files are written here by hand from the names of
// ECMA-376 Part 1 and RTF 1.9.1, not made in Word.
import * as docxWrite from '../src/io/docx-write';
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type ParaStyle, type TableData } from '../src/model';
import { ACS_1996 } from '../src/style';
import { bracketsAround } from '../src/objects';
import { applyStyle } from '../src/drawing-styles';
import { bracketsUnsettled } from '../src/chem/bracket-refit';
import { readCml } from '../src/io/cml';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { writeDocumentFile } from '../src/io/doc-files';
import { readRtf } from '../src/io/rtf';
import { newDiagram, putDiagram } from '../src/design/diagrams';
import { listInfo } from '../src/text/paragraphs';
import { DocFile } from '../src/document/doc-file';
import { changeCharStyle, changeStyle, newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { proposeFigures } from '../src/ui/doc-figure-offer';
import { DocSiPanel, DocSiUI } from '../src/ui/doc-si';
import { docMode } from './doc-mode-harness';
import type * as rt from '../src/richtext';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = { async picture() { return { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>', w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
const u8 = (s: string) => new Uint8Array(strToU8(s));
/** A Word file of these paragraphs, with these parts beside them (their paths in the word folder, but for customXml). */
function docx(body: string, more: Record<string, [type: string, xml: string]> = {}): Uint8Array {
  const target = (p: string) => (p.startsWith('customXml/') ? `../${p}` : p);
  return zipSync({
    '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
    '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Object.entries(more).map(([p, [type]], i) => `<Relationship Id="rId${i + 1}" Type="${R}${type}" Target="${target(p)}"/>`).join('')}</Relationships>`),
    'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`),
    ...Object.fromEntries(Object.entries(more).map(([p, [, xml]]) => [p.startsWith('customXml/') ? p : `word/${p}`, u8(xml)])),
  });
}
const comments = (each: string[]): [string, string] => ['comments', `<?xml version="1.0"?><w:comments ${W}>${each.map((x, i) => `<w:comment w:id="${i}" w:author="Researcher">${x}</w:comment>`).join('')}</w:comments>`];

describe('a diagram opened from Word', () => {
  it('keeps the dot of a radical that starts a shape\'s text, when another shape is retyped there', async () => {
    const d = newDocument(), n = runStyleOf(d.styles.Normal), doc = new Doc();
    doc.edit('d', () => { putDiagram(doc, { bondLength: 14.4 } as never, newDiagram('process', '•CH3\nMethane'), { x: 0, y: 0 }); });
    const t: DocText = { ...d, runs: [objectRun(1, n)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'drawing', contents: doc.contents() } } };
    const files = unzipSync(await writeDocx(t, { ...deps, async picture() { return { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>', x: 0, y: 0, w: 80, h: 40 }; } })), xml = strFromU8(files['word/document.xml']);
    expect(xml).toContain('>Methane<');
    files['word/document.xml'] = u8(xml.replaceAll('>Methane<', '>Ethane<'));
    const back = Object.values((await readDocx(zipSync(files))).doc.objects)[0];
    expect(back.kind === 'drawing' && back.contents.shapes.find((x) => x.diagram)?.diagram?.text).toBe('•CH3\nEthane');
  });
});

describe('a Chem4Word structure flipped here', () => {
  it('has the mirror image in its CML, as it is shown', async () => {
    const id = 'aaaaaaaabbbbccccddddeeeeeeeeeeee';
    const cml = `<?xml version="1.0" encoding="utf-8"?><cml:cml xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"><c4w:customXmlPartGuid>${id}</c4w:customXmlPartGuid><cml:molecule id="m1"><cml:atomArray>`
      + '<cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="C" x2="17" y2="10"/><cml:atom id="a3" elementType="O" x2="34" y2="0"/><cml:atom id="a4" elementType="N" x2="17" y2="30"/></cml:atomArray><cml:bondArray>'
      + '<cml:bond id="b1" atomRefs2="a2 a1" order="S"/><cml:bond id="b2" atomRefs2="a2 a3" order="S"/><cml:bond id="b3" atomRefs2="a2 a4" order="S"><cml:bondStereo>W</cml:bondStereo></cml:bond></cml:bondArray></cml:molecule></cml:cml>';
    const DML = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"';
    const file = docx(`<w:p><w:sdt><w:sdtPr><w:alias w:val="Chemistry"/><w:tag w:val="${id}"/><w:id w:val="99"/></w:sdtPr><w:sdtContent><w:r><w:drawing ${DML}><wp:inline><wp:extent cx="508000" cy="508000"/><wp:docPr id="5" name="Group 5"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:wgp/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:sdtContent></w:sdt></w:p>`, { 'customXml/item1.xml': ['customXml', cml] });
    const readDeps = { cml: (t: string) => readCml(t), drawingSize: () => ({ w: 40, h: 40 }) };
    const read = async (b: Uint8Array) => { const { doc } = await readDocx(b, readDeps), at = Number(Object.keys(doc.objects)[0]), o = doc.objects[at]; if (o?.kind !== 'drawing' || !o.c4w) throw new Error('no structure'); return { doc, at, o }; };
    const cmlOf = (b: Uint8Array) => Object.values(unzipSync(b)).map((x) => strFromU8(x)).find((x) => x.startsWith('<?xml') && x.includes('customXmlPartGuid>'))!;
    /** Which way round the three others go about the carbon, seen from the front, with the wedge toward the reader. */
    const turn = (text: string) => {
      const c = readCml(text)!, at = (el: number) => c.atoms.find((a) => a.z === el && !(el === 6 && c.bonds.filter((b) => b.a1 === a.id || b.a2 === a.id).length > 1))!;
      const mid = c.atoms.find((a) => c.bonds.filter((b) => b.a1 === a.id || b.a2 === a.id).length === 3)!, [p, q] = [at(6), at(8)];
      expect(c.bonds.some((b) => b.display === 'solid' || b.display === 'wedge' || /wedge/i.test(b.display))).toBe(true);
      return Math.sign((p.x - mid.x) * (q.y - mid.y) - (p.y - mid.y) * (q.x - mid.x)) * (at(7).y < mid.y ? 1 : -1);
    };
    const { doc, at, o } = await read(file);
    const flipped = await writeDocx({ ...doc, objects: { ...doc.objects, [at]: { ...o, flipH: true } } }, deps);
    expect(turn(cmlOf(flipped))).toBe(-turn(cml));
    // (opened and saved again it is left as it is; flipped back, it is the first again)
    const again = await read(flipped);
    expect(again.o.flipH).toBe(true);
    expect(cmlOf(await writeDocx(again.doc, deps))).toBe(cmlOf(flipped));
    const { flipH: _f, ...back } = again.o;
    expect(turn(cmlOf(await writeDocx({ ...again.doc, objects: { ...again.doc.objects, [again.at]: back } }, deps)))).toBe(turn(cml));
    // copies of it in one file, one of them flipped in Word: both stay Chem4Word's, a third changed here doesn't
    const link = { guid: o.c4w!.guid, sig: o.c4w!.sig }, moved = { ...o.contents, atoms: o.contents.atoms.map((a) => (a.z === 7 ? { ...a, z: 15 } : a)) };
    const copies = { ...doc, objects: { 1: o, 2: { ...o, flipH: true, c4w: { ...link, sig: `${link.sig} mirrored` } }, 3: { ...o, contents: moved, c4w: link } } };
    expect([...docxWrite.c4wUnlinked(copies)]).toEqual([3]);
  });
});

describe('a list item that begins with two page breaks', () => {
  it('goes on with the numbers of the levels above it', async () => {
    const lvl = (i: number, text: string) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="${text}"/></w:lvl>`;
    const numbering = `<?xml version="1.0"?><w:numbering ${W}><w:abstractNum w:abstractNumId="0">${lvl(0, '%1.')}${lvl(1, '%1.%2.')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
    const p = (level: number, text: string, breaks = 0) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="1"/></w:numPr></w:pPr>${'<w:r><w:br w:type="page"/></w:r>'.repeat(breaks)}<w:r><w:t>${text}</w:t></w:r></w:p>`;
    const marks = async (breaks: number) => {
      const { doc } = await readDocx(docx(p(0, 'A') + p(0, 'B') + p(1, 'sub', breaks) + p(0, 'C'), { 'numbering.xml': ['numbering', numbering] }));
      return { marks: listInfo(doc.paras).map((x) => x.marker).filter((m) => m !== null), pages: doc.paras.filter((x) => x.pageBreak).length };
    };
    const usual = await marks(0);
    expect(usual.marks).toHaveLength(4);
    expect(await marks(2)).toEqual({ marks: usual.marks, pages: 2 });
  });
});

describe('a list in the cells of a Rich Text table', () => {
  const LISTS = (start: number) => `{\\*\\listtable{\\list\\listtemplateid1{\\listlevel\\levelnfc0\\leveljc0\\levelstartat${start}{\\leveltext\\'02\\'00.;}{\\levelnumbers\\'01;}}\\listid5}}{\\*\\listoverridetable{\\listoverride\\listid5\\listoverridecount0\\ls1}}`;
  const cellParas = (rtf: string): { cells: ParaStyle[][]; doc: DocText } => {
    const { doc } = readRtf(u8(`{\\rtf1\\ansi${rtf}}`));
    const tab = Object.values(doc.objects).flatMap((o): TableData[] => (o.kind === 'table' ? [o.table] : []))[0];
    return { cells: tab.rows.flatMap((r) => r.map((c) => c.paras ?? [])), doc };
  };
  const nums = (ps: ParaStyle[]) => listInfo(ps).map((x) => x.n);
  it('starts at the number the list starts at, and goes on from cell to cell and past the table', () => {
    const { cells, doc } = cellParas(`${LISTS(5)}\\trowd\\cellx3000\\cellx6000\\pard\\intbl\\ls1\\ilvl0 one\\par two\\cell three\\cell\\row\\pard\\ls1\\ilvl0 four\\par`);
    expect(cells.map(nums)).toEqual([[5, 6], [7]]);
    expect(nums(doc.paras).filter((n) => n !== undefined)).toEqual([8]);
  });
  it('and a cell that ends in \\par does not count its end', () => {
    const { cells, doc } = cellParas(`${LISTS(5)}\\trowd\\cellx3000\\cellx6000\\pard\\intbl\\ls1\\ilvl0 one\\par two\\par\\cell three\\cell\\row\\pard\\ls1\\ilvl0 four\\par`);
    expect(cells.map(nums)).toEqual([[5, 6], [7]]);
    expect(nums(doc.paras).filter((n) => n !== undefined)).toEqual([8]);
  });
});

describe('a style changed with others based on it', () => {
  it('leaves a setting of a style\'s own when the other passes through the same value', () => {
    let t = newDocument();
    const N = t.styles.Normal;
    t = { ...t, styles: { ...t.styles, Child: { ...N, id: 'Child', name: 'Child', basedOn: 'Normal', size: 14 } } };
    for (const size of [14, 16]) t = changeStyle(t, { ...t.styles.Normal, size });
    expect(t.styles.Child.size).toBe(14);
    // (set to the same by hand, it follows again)
    t = changeStyle(t, { ...t.styles.Child, size: 16 });
    t = changeStyle(t, { ...t.styles.Normal, size: 18 });
    expect(t.styles.Child.size).toBe(18);
  });
  it('and still does after the document was saved as a Word file and opened again', async () => {
    let t = newDocument();
    t = { ...t, runs: [{ text: 'Words', cstyle: 'B' }, { text: '\n' }, { text: 'more' }], paras: [{ style: 'Child' }, {}], styles: { ...t.styles, Child: { ...t.styles.Normal, id: 'Child', name: 'Child', basedOn: 'Normal', size: 14 } },
      charStyles: { A: { id: 'A', name: 'A', color: '#ff0000' }, B: { id: 'B', name: 'B', basedOn: 'A', color: '#0000ff' } } };
    t = changeCharStyle(changeStyle(t, { ...t.styles.Normal, size: 14 }), { id: 'A', name: 'A', color: '#0000ff' });
    let back = (await readDocx(await writeDocumentFile(t, 'docx'))).doc;
    back = changeCharStyle(changeStyle(back, { ...back.styles.Normal, size: 16 }), { ...back.charStyles!.A, color: '#00ff00' });
    expect([back.styles.Child.size, back.charStyles!.B.color]).toEqual([14, '#0000ff']);
  });

  it('leaves the color given by hand to words in a character style that had none', () => {
    const d = newDocument(), n = runStyleOf(d.styles.Normal);
    let t: DocText = { ...d, charStyles: { A: { id: 'A', name: 'A' }, B: { id: 'B', name: 'B', basedOn: 'A' } }, paras: [{}],
      runs: [{ ...n, text: 'red', cstyle: 'B', color: '#ff0000' }, { ...n, text: 'plain', cstyle: 'B' }, { ...n, text: 'mine', cstyle: 'A', color: '#ff0000' }] };
    t = changeCharStyle(t, { ...t.charStyles!.A, color: '#0000ff', size: 20 });
    const of = (x: string) => t.runs.find((r) => r.text === x)!;
    expect([of('red').color, of('plain').color, of('mine').color]).toEqual(['#ff0000', '#0000ff', '#ff0000']);
    // (its size was the paragraph's)
    expect(of('red').size).toBe(20);
  });
  it('and gives a size to words in a table cell whose size is the table style\'s, not to words sized by hand among others there', () => {
    const d = newDocument(), n = runStyleOf(d.styles.Normal), cell = (...sizes: number[]) => ({ runs: sizes.map((size, i) => ({ ...n, size, text: `w${i} `, ...(i === 0 ? { cstyle: 'A' } : {}) })), paras: [{}] });
    const t = { ...d, charStyles: { A: { id: 'A', name: 'A' } }, runs: [objectRun(1)], paras: [{}], objects: { 1: { kind: 'table', table: { cols: [50, 50, 50], rows: [[cell(10), cell(10, 10), cell(14, 10)]] } } } } as unknown as DocText;
    const got = changeCharStyle(t, { id: 'A', name: 'A', size: 16 });
    expect((got.objects[1] as unknown as { table: { rows: { runs: { size?: number }[] }[][] } }).table.rows[0].map((c) => c.runs[0].size)).toEqual([16, 16, 14]);
  });
  it('and gives a size to a footnote\'s and a header\'s words, which are smaller than Normal\'s', () => {
    const d = newDocument(), small = { text: 'x', cstyle: 'A', size: 10 };
    const t: DocText = { ...d, charStyles: { A: { id: 'A', name: 'A' } }, runs: [objectRun(1)], paras: [{}], objects: { 1: { kind: 'note', runs: [small] } as never }, hf: { ...d.hf, bodies: { header: { runs: [small], paras: [{}] } } } as never };
    const got = changeCharStyle(t, { id: 'A', name: 'A', size: 20 });
    expect((got.objects[1] as { runs: { size?: number }[] }).runs[0].size).toBe(20);
    expect((got.hf as unknown as { bodies: { header: { runs: { size?: number }[] } } }).bodies.header.runs[0].size).toBe(20);
  });
});

describe('Convert to Figures', () => {
  const beside = (marks: Partial<rt.RunStyle>[]) => {
    const chain = new Doc();
    chain.edit('draw', () => { let a = chain.addAtom(0, 0); for (let i = 1; i < 3; i++) { const b = chain.addAtom(i * 17, i % 2 ? -10 : 0); chain.addBond(a.id, b.id); a = b; } });
    const d = newDocument(), n = runStyleOf(d.styles.Normal);
    const o = { kind: 'drawing' as const, contents: chain.contents() };
    return proposeFigures(new DocFile({ ...d, runs: [{ ...objectRun(1, n), ...marks[0] }, { ...n, text: ' ', ...marks[1] }, { ...objectRun(2, n), ...marks[2] }], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: o, 2: o } })).map((p) => p.ids);
  };
  it('keeps structures beside each other apart where one is a tracked change or has a comment', () => {
    expect(beside([{}, {}, {}])).toEqual([[1, 2]]);
    const rev = JSON.stringify({ kind: 'ins', author: 'Researcher' });
    expect(beside([{}, {}, { rev }])).toEqual([[1], [2]]);
    expect(beside([{ rev }, {}, {}])).toEqual([[1], [2]]);
    expect(beside([{}, {}, { cmt: '1' }])).toEqual([[1], [2]]);
    // (nor a tracked change of its formatting, or its link)
    expect(beside([{}, {}, { fmt: 'Researcher|2026-01-01T00:00:00Z|{}' }])).toEqual([[1], [2]]);
    expect(beside([{}, {}, { link: 'https://example.org/' }])).toEqual([[1], [2]]);
  });
});

describe('an embedded file shown as an icon', () => {
  it('leaves the document shown meanwhile alone', async () => {
    const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const embed = { bin: 'data:application/octet-stream;base64,AAAA', progId: 'Word.Document.12', ext: 'docx' };
    const t = () => ({ runs: [{ text: 'A ' }, objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'picture', src: PIC, w: 40, h: 40, px: { w: 64, h: 64 }, embed: { ...embed } } } }) as never;
    let drawn: (p: unknown) => void = () => {};
    const { dm, f } = await docMode(t(), { objectPicture: () => new Promise((r) => { drawn = r; }) });
    const other = new DocFile({ ...newDocument(), ...(t() as object) } as DocText), was = JSON.stringify(other.t.objects);
    const done = (dm as never as { embeddedIcon(id: number, icon: boolean): Promise<void> }).embeddedIcon(1, true);
    dm.show({ id: 2, mode: 'document', name: 'Other', document: other, sheetState: null } as never);
    drawn({ src: PIC, w: 20, h: 20 });
    await done;
    expect(JSON.stringify(other.t.objects)).toBe(was);
    expect(f.t.objects[1]).toMatchObject({ w: 40 });
  }, 60_000);
});

describe('the Linked SI panel', () => {
  it('puts no value of the document shown before into the one shown now', async () => {
    const table = (): DocText['objects'][number] => ({ kind: 'table', table: { cols: [60, 60], header: 1, rows: [[{ runs: [{ text: 'Compound' }] }, { runs: [{ text: 'Yield (%)' }] }], [{ runs: [{ text: '2a', bold: true }] }, { runs: [{ text: '85' }] }]] } as unknown as TableData });
    const file = () => new DocFile({ ...newDocument(), siLink: { path: 'si', title: 'Example SI' }, runs: [objectRun(1)], paras: [{}], objects: { 1: table() } } as DocText);
    const files = [file(), file()];
    let shown = files[0], used = 0, wait: Promise<void> | null = null;
    const view = { title: 'Example SI', pages: new Map(), data: new Map([['c1', { yield: '91' }]]), targets: [{ key: 'c1', kind: 'compound', label: '2a', caption: 'Example', mark: 'c1' }] };
    const si = { view: async () => { await wait; return view; }, open: () => [{ path: 'si', title: 'Example SI' }], openCompound: () => {} };
    const host = { file: () => shown, ed: () => shown.ed, insertObject: () => 1, flash: () => {}, focus: () => {}, si: () => si, picture: async () => null } as never;
    const body = document.createElement('div'), ui = new DocSiUI(host), panel = new DocSiPanel(document.createElement('section'), body, ui, host);
    ui.useSiValue = () => { used++; return true; };
    panel.refresh();
    await new Promise((r) => setTimeout(r, 5));
    const use = [...body.querySelectorAll('button')].find((b) => /^Use/.test(b.textContent ?? ''));
    expect(use, body.textContent ?? '').toBeDefined();
    // (the other document comes in while its SI is still being read)
    wait = new Promise(() => {});
    shown = files[1];
    panel.refresh();
    use!.click();
    expect(used).toBe(0);
  });
});

describe('a drawing given another style', () => {
  it('has its brackets to be checked when a structure beside it comes to stand in them, whichever was drawn first', () => {
    const told = [true, false].map((beforeIt) => {
      const doc = new Doc(), L = doc.style.bondLength;
      // (a chain straight up to them, outside at its old size and among their atoms at its new one)
      const beside = () => { let last = 0; for (let i = 0; i < 4; i++) { const a = doc.addAtom((2.4 + (i % 2) / 2) * L, (0.9 + 0.866 * i) * L).id; if (i) doc.addBond(last, a); last = a; } };
      doc.edit('d', () => {
        if (beforeIt) beside();
        let last = 0;
        for (let i = 0; i < 6; i++) { const a = doc.addAtom(i * 0.866 * L, i % 2 ? -0.5 * L : 0).id; if (i) doc.addBond(last, a); last = a; }
        const [l, r] = bracketsAround({ x1: 0.43 * L, y1: -1.1 * L, x2: 3.9 * L, y2: 0.6 * L }, 'square');
        doc.addShape({ ...l, bracketPair: 1 }); doc.addShape({ ...r, repeat: 'n', bracketPair: 1 });
        if (!beforeIt) beside();
      });
      bracketsUnsettled(doc);
      doc.edit('style', () => applyStyle(doc, { ...ACS_1996, bondLength: 2 * L }, 'restyle'));
      return bracketsUnsettled(doc);
    });
    expect(told).toEqual([true, true]);
  });
});
