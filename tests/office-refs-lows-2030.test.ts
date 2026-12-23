// @vitest-environment jsdom
//
// References, pasted copies, Word and PowerPoint files and SI Project: small fixes of 23 December 2026. Every file here is
// built in the test itself, and every name in it is made up. Word's markup follows ECMA-376 Part 1, 17.6.17 (sectPr), 17.7.5.1
// (docDefaults) and 17.7.6 (table styles); the slides' 20.1.7.6 (xfrm); .doc files [MS-DOC] 2.5.1 (the FIB's fEncrypted).

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { delatex, parseBibtex, splitAuthors } from '../src/document/references';
import { endNoteRecord, fromEndNote } from '../src/document/live-cites';
import { checkedOwn } from '../src/document/own-clip';
import { parsePmids } from '../src/library/online';
import { loadSpeller, Speller } from '../src/text/spelling';
import { editParas, listInfo } from '../src/text/paragraphs';
import type { ParaStyle } from '../src/model';
import { emptyTable } from '../src/table';
import { newDocument } from '../src/document/document';
import * as rt from '../src/richtext';
import { readDocx } from '../src/io/docx';
import { readPptx } from '../src/io/pptx-read';
import { NS, Package, REL as PREL } from '../src/io/ooxml';
import { writeCfb } from '../src/io/cfb';
import { readFile } from '../src/si/ms-read';
import { readSiFile } from '../src/si/si-import-read';
import { docMode } from './doc-mode-harness';
import { typingPrefs } from '../src/text/typing';
import { checkSpelling, setSiDictionary } from '../src/ui/si-spell';

const speller = vi.hoisted(() => {
  let words = new Set<string>();
  const sets: string[][] = [];
  return { sets, one: { get personal() { return words; }, setPersonal: (w: Iterable<string>) => { words = new Set(w); sets.push([...words]); }, ignore: () => {}, misspelled: () => [] } };
});
vi.mock('../src/text/spelling', async (orig) => ({ ...await orig<typeof import('../src/text/spelling')>(), loadSpeller: vi.fn(async () => speller.one) }));

describe('References', () => {
  const GROUP = 'Example Chemicals, Inc.';
  const cite = (...names: string[]) => fromEndNote(`<EndNote><Cite><record><contributors><authors>${names.map((n) => `<author>${n}</author>`).join('')}</authors></contributors><titles><title>T</title></titles></record></Cite></EndNote>`)!.items[0].ref;
  const authors = (xml: string) => [...xml.matchAll(/<author>(.*?)<\/author>/g)].map((m) => m[1]);

  it('a group from EndNote whose braces are taken off goes back as a person', () => {
    const r = cite('Example Chemicals,, Inc.', 'Doe, Jane');
    expect(r.authors).toEqual([`{${GROUP}}`, 'Doe, Jane']);
    expect(endNoteRecord(r)).toBe(r.live!.record);
    expect(authors(endNoteRecord({ ...r, authors: [GROUP, 'Doe, Jane'] }))).toEqual([GROUP, 'Doe, Jane']);
    expect(authors(endNoteRecord({ ...r, authors: [`{${GROUP}}`, 'Roe, R.'] }))).toEqual(['Example Chemicals,, Inc.', 'Roe, R.']);
  });

  it('a group from EndNote with no comma stays a group under a new name', () => {
    const r = cite('IUPAC,', 'Doe, Jane');
    expect(authors(endNoteRecord({ ...r, authors: ['IUPAC Commission', 'Doe, Jane'] }))).toEqual(['IUPAC Commission,', 'Doe, Jane']);
    expect(authors(endNoteRecord({ ...r, authors: ['{IUPAC Commission}', 'Doe, Jane'] }))).toEqual(['IUPAC Commission,', 'Doe, Jane']);
    expect(authors(endNoteRecord({ ...r, authors: ['Roe, R.', 'IUPAC Red Book Team', 'Doe, Jane'] }))).toEqual(['Roe, R.', 'IUPAC Red Book Team,', 'Doe, Jane']);
    expect(authors(endNoteRecord({ ...cite('Smith, J.', 'IUPAC,'), authors: ['ACS'] }))).toEqual(['ACS,']);
    // (a person put in its place, or a name put in beside it, is a person)
    for (const person of ['Jane Roe', 'Plato']) expect(authors(endNoteRecord({ ...r, authors: [person, 'Doe, Jane'] }))).toEqual([person, 'Doe, Jane']);
    expect(authors(endNoteRecord({ ...r, authors: ['Roe, R.', 'Doe, Jane'] }))).toEqual(['Roe, R.', 'Doe, Jane']);
    expect(authors(endNoteRecord({ ...r, authors: ['Roe', 'IUPAC', 'Doe, Jane'] }))).toEqual(['Roe', 'IUPAC,', 'Doe, Jane']);
  });

  it('an author line that starts with AND is read without it', () => {
    expect(splitAuthors('Doe, Jane\nAND Roe, R.\nand Poe, E.')).toEqual(['Doe, Jane', 'Roe, R.', 'Poe, E.']);
    // (And is a family name too)
    expect(splitAuthors('And M')).toEqual(['And M']);
  });

  it('a numbered list of PubMed IDs on one line gives the IDs alone', () => {
    for (const joined of [' and ', ' & ', ', ', ' AND ', '\n']) expect(parsePmids(`1. 31234567${joined}2. 31234568`), joined).toEqual(['31234567', '31234568']);
    expect(parsePmids('1. 31234567')).toEqual(['31234567']);
    // (short IDs in no list are IDs)
    expect(parsePmids('12 and 13.')).toEqual(['12', '13']);
    for (const s of ['12. 13', '1234. 5678']) expect(parsePmids(s)).toHaveLength(2);
    expect(parsePmids('1. 31234567 and 3. 31234568')).toEqual(['31234567', '31234568']);
    expect(parsePmids('12 & 13')).toEqual(['12', '13']);
  });

  it('charges in \\ce formulas are raised without braces and round other commands', () => {
    expect(delatex('\\ce{M^n+} and \\ce{M^2n-}')).toBe('Mⁿ⁺ and M²ⁿ⁻');
    expect(delatex('\\ce{Fe^{\\mathrm{3+}}} salts')).toBe('Fe³⁺ salts');
    expect(delatex('\\ce{[Fe(CN)_6]^{\\text{\\textbf{3-}}}}')).toBe('[Fe(CN)6]³⁻');
    expect(parseBibtex('@article{k, title = {Oxidation of \\ce{SO3^{\\mathrm{2-}}} by \\ce{O2}}}')[0].title).toBe('Oxidation of SO3²⁻ by O2');
    // (a mass number doesn't go on into its element and a hyphen after it)
    expect(delatex('\\ce{^13C-NMR} and \\ce{^1H-^13C} HSQC with \\ce{^18F-FDG}')).toBe('¹³C-NMR and ¹H-¹³C HSQC with ¹⁸F-FDG');
    expect(delatex('\\ce{Fe^II} and \\ce{Fe^{II}}')).toBe('FeII and FeII');
    // (braces that don't pair up, and many of them, are passed over)
    expect(delatex('\\ce{SO4^2-')).toContain('SO4');
    expect(delatex('\\ce{^{'.repeat(20000)).length).toBeLessThan(100000);
  });
});

describe('Spelling', () => {
  it('rms² and obs² are not checked as words', () => {
    const sp = new Speller({ english: 'the\nand\nvalues', chemistry: '', lab: '' });
    const wrong = (text: string, raised = (_i: number) => false) => sp.misspelled(text, raised).map(([a, b]) => text.slice(a, b));
    expect(wrong('the rms² and obs² values³')).toEqual([]);
    // (typed raised, and a word with a reference mark is still checked)
    expect(wrong('the rms2 and valeus1', (i) => i === 7 || i === 19)).toEqual(['valeus']);
  });
});

describe('Paragraphs pasted across two paragraphs', () => {
  const xe = (main: string): ParaStyle => ({ xe: [{ main }], marks: [`m${main}`] });
  const mains = (paras: ParaStyle[]) => paras.map((p) => [(p.xe ?? []).map((x) => x.main).join(), (p.marks ?? []).join()]);
  it('leave the second one\'s index entry and bookmark with what is left of its text', () => {
    // Alp|ha ⏎ Be|ta, with "x ⏎ y" pasted: Alpx ⏎ yta
    expect(mains(editParas([xe('Alpha'), xe('Beta')], 'Alpha\nBeta', 3, 8, 'x\ny', [{}, {}]))).toEqual([['Alpha', 'mAlpha'], ['Beta', 'mBeta']]);
    // (typed text too, and with the second paragraph whole)
    expect(mains(editParas([xe('Alpha'), xe('Beta')], 'Alpha\nBeta', 3, 8, 'x\ny'))).toEqual([['Alpha', 'mAlpha'], ['Beta', 'mBeta']]);
    expect(mains(editParas([xe('Alpha'), xe('Beta')], 'Alpha\nBeta', 3, 6, 'x\ny', [{}, {}]))).toEqual([['Alpha', 'mAlpha'], ['Beta', 'mBeta']]);
    // (from the first one's start too, where nothing says how the text put in is set)
    expect(mains(editParas([xe('Alpha'), xe('Beta')], 'Alpha\nBeta', 0, 8, 'x\ny'))).toEqual([['Alpha', 'mAlpha'], ['Beta', 'mBeta']]);
    // (one left whole keeps its entry, also when one that reads the same is pasted before it)
    expect(mains(editParas([xe('Alpha'), xe('Beta')], 'Alpha\nBeta', 3, 6, 'x\ny\nz', [{}, { xe: [{ main: 'Beta' }] }, {}]))[2][0]).toBe('Beta');
    // (with none of its text left, or one line pasted, they are in the paragraph it joined)
    expect(mains(editParas([xe('Alpha'), xe('Beta')], 'Alpha\nBeta', 3, 10, 'x\ny', [{}, {}]))[0][0]).toBe('Alpha,Beta');
    expect(mains(editParas([xe('Alpha'), xe('Beta')], 'Alpha\nBeta', 3, 8, 'x'))).toEqual([['Alpha,Beta', 'mAlpha,mBeta']]);
  });
});

describe('Document copies from another window', () => {
  const copy = (rows: number, cols: number, more = {}) => {
    const table = { ...emptyTable(1, cols, 10), rows: Array.from({ length: rows }, () => Array.from({ length: cols }, () => ({ runs: [] }))), ...more };
    return { runs: [{ text: '\ufffc', obj: 1 }], paras: [{}], objects: { 1: { kind: 'table', table } } };
  };
  it('bring tables of more than 10,000 rows, and as wide as a table here can be', () => {
    const long = checkedOwn(copy(10_050, 2, { rowH: Array(10_050).fill(null) }))!.objects[1] as { table: { rows: unknown[]; rowH: unknown[] } };
    expect([long.table.rows.length, long.table.rowH.length]).toEqual([10_050, 10_050]);
    expect(checkedOwn(copy(2, 1024))!.objects[1]).toBeTruthy();
  });
  it('with more than a million table cells in all are not taken, and that is found at once', () => {
    const one = copy(1000, 600), two = { ...one, objects: { 1: one.objects[1], 2: one.objects[1] } };
    const t0 = performance.now();
    expect(checkedOwn(two)).toBeNull();
    expect(checkedOwn(copy(1, 1, { edges: Array.from({ length: 1100 }, () => Array(1000).fill({})) }))).toBeNull();
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(checkedOwn({ ...one, objects: { 1: { kind: 'table', table: { rows: 'x', edges: 5 } }, 2: { kind: 'table' }, 3: null } })).not.toBeNull();
  });
});

describe('Word files', () => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', R = 'http://schemas.openxmlformats.org';
  const MAIN = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
  const docx = (body: string, styles = '', numbering = '') => zipSync({
    '[Content_Types].xml': strToU8(`<Types xmlns="${R}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${MAIN}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${MAIN}.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="${MAIN}.numbering+xml"/></Types>`),
    '_rels/.rels': strToU8(`<Relationships xmlns="${R}/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`<Relationships xmlns="${R}/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${R}/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`),
    'word/styles.xml': strToU8(`<w:styles ${W}>${styles}</w:styles>`),
    'word/numbering.xml': strToU8(`<w:numbering ${W}>${numbering}</w:numbering>`),
    'word/document.xml': strToU8(`<w:document ${W}><w:body>${body}</w:body></w:document>`),
  });
  const sect = (w: number, h: number) => `<w:sectPr><w:pgSz w:w="${w * 20}" w:h="${h * 20}"/></w:sectPr>`;
  const cell = (ppr: string) => `<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc><w:p><w:pPr>${ppr}</w:pPr><w:r><w:t>in</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`;
  const p = (t: string, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}<w:r><w:t>${t}</w:t></w:r></w:p>`;

  it('section properties inside a table cell set no paper and end no section', async () => {
    const { doc } = await readDocx(docx(`${cell(sect(400, 500))}${p('one', sect(600, 700))}${p('two')}${sect(612, 792)}`));
    expect([doc.page.w, doc.page.h]).toEqual([600, 700]);
    expect(doc.paras.filter((q) => q.section).map((q) => q.section!.page!.w)).toEqual([612]);
    const inBox = `<w:p><w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" style="width:90pt;height:30pt"><v:textbox><w:txbxContent>${p('t', sect(300, 300))}</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>`;
    expect((await readDocx(docx(`${inBox}${sect(500, 600)}`))).doc.page.w).toBe(500);
    expect((await readDocx(docx(`${cell(`<w:sectPrChange>${sect(1, 1)}</w:sectPrChange>`)}${p('a')}${sect(500, 600)}`))).doc.page.w).toBe(500);
  });

  it('list items in the rows left out of a huge table are counted where the document\'s defaults or the table\'s style number them', async () => {
    const num = `<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>`;
    const inList = '<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>';
    // (a million cells of 63 columns: 15,873 rows; three more are left out)
    const row = '<w:tr><w:tc><w:tcPr><w:gridSpan w:val="63"/></w:tcPr><w:p/></w:tc></w:tr>', wide = `<w:tr><w:tc><w:tcPr><w:gridSpan w:val="63"/></w:tcPr><w:p><w:pPr><w:numPr><w:numId w:val="0"/></w:numPr></w:pPr></w:p></w:tc></w:tr>`;
    const huge = (tblPr: string) => `<w:tbl>${tblPr}<w:tblGrid>${'<w:gridCol w:w="200"/>'.repeat(63)}</w:tblGrid>${wide.repeat(15_900)}${row.repeat(3)}</w:tbl>`;
    const after = async (tblPr: string, styles: string) => {
      const { doc } = await readDocx(docx(`${huge(tblPr)}${p('After', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')}<w:sectPr/>`, styles, num));
      const at = rt.plainText(doc.runs).split('\n').indexOf('After');
      return listInfo(doc.paras)[at].marker + (doc.paras[at].startAt ?? '');
    };
    expect(await after('', `<w:docDefaults><w:pPrDefault>${inList}</w:pPrDefault></w:docDefaults>`)).toContain('4');
    expect(await after('<w:tblPr><w:tblStyle w:val="T"/></w:tblPr>', `<w:style w:type="table" w:styleId="T"><w:name w:val="T"/>${inList}</w:style>`)).toContain('4');
  }, 120_000);
});

const EMU = 12700;
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;
function pptDeck(body: string | ((rids: string[]) => string), layoutTree = '', masterTree = '', layoutType = 'blank', parts: { path: string; rel: string; bytes: Uint8Array }[] = []): Uint8Array {
  const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
  const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
  const S = 'ppt/slides/slide1.xml';
  const pkg = new Package();
  pkg.defaultType('png', 'image/png');
  pkg.relate('', PREL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml';
  const mRel = pkg.relate(P, PREL.slideMaster, 'slideMasters/slideMaster1.xml');
  const sRel = pkg.relate(P, PREL.slide, 'slides/slide1.xml');
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${mRel}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${sRel}"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  const M = 'ppt/slideMasters/slideMaster1.xml';
  pkg.relate(M, PREL.theme, '../theme/theme1.xml');
  pkg.add('ppt/theme/theme1.xml', `${H}<a:theme xmlns:a="${NS.a}" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"/></a:themeElements></a:theme>`, ct('theme'));
  const lRel = pkg.relate(M, PREL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}${masterTree}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>`
    + `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="${lRel}"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
  const L = 'ppt/slideLayouts/slideLayout1.xml';
  pkg.relate(L, PREL.slideMaster, '../slideMasters/slideMaster1.xml');
  pkg.add(L, `${H}<p:sldLayout ${X} type="${layoutType}" preserve="1"><p:cSld name="Blank"><p:spTree>${GRP}${layoutTree}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  pkg.relate(S, PREL.slideLayout, '../slideLayouts/slideLayout1.xml');
  const rids = parts.map((q) => { pkg.add(q.path, q.bytes); return pkg.relate(S, q.rel, '../' + q.path.slice('ppt/'.length)); });
  pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${typeof body === 'string' ? body : body(rids)}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}

const pic = (id: number, idx: number, rid: string) => `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id}"/><p:cNvPicPr/><p:nvPr><p:ph type="pic" idx="${idx}"/></p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/></p:blipFill><p:spPr>${xf(10 * id, 10, 50, 40)}</p:spPr></p:pic>`;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const image = [{ path: 'ppt/media/image1.png', rel: PREL.image, bytes: PNG }];


describe('PowerPoint files: a placeholder with half a place, or a turn alone', () => {
  const box = (own: string, words = '') => `<p:sp><p:nvSpPr><p:cNvPr id="6" name="Text"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${own}</p:spPr><p:txBody><a:bodyPr/><a:p>${words && `<a:r><a:t>${words}</a:t></a:r>`}</a:p></p:txBody></p:sp>`;
  const whole = xf(100, 100, 300, 200);
  const HALVES = ['<a:xfrm/>', '<a:xfrm><a:off x="0" y="0"/></a:xfrm>', '<a:xfrm><a:ext cx="12700" cy="12700"/></a:xfrm>'];
  const text = (own: string, layout: string, master = '') => readPptx(pptDeck(box(own, 'Words'), box(layout), master && box(master), 'obj')).slides[0].contents.captions[0];
  const picture = (own: string, layout: string, master = '') => readPptx(pptDeck((r) => pic(8, 1, r[0]).replace(/<a:xfrm>.*<\/a:xfrm>/, own), box(layout), master && box(master), 'obj', image)).slides[0].contents.shapes.find((q) => q.kind === 'picture')!;

  it('on the slide takes its layout\'s place', () => {
    for (const half of HALVES) {
      const c = text(half, whole), q = picture(half, whole);
      expect([c.x, c.wrap!].map(Math.round), half).toEqual([107, 286]);
      expect([q.x1, q.y1, q.x2, q.y2].map(Math.round), half).toEqual([100, 100, 400, 300]);
    }
    // (a whole one of its own is its own)
    expect(Math.round(picture(xf(20, 30, 40, 50), whole).x1)).toBe(20);
  });

  it('that says only how it is turned is turned in the place it takes', () => {
    const turned = '<a:xfrm rot="1800000"/>';
    const rot = (o: { rot?: number }) => Math.round(o.rot ?? 0);
    expect([rot(text(turned, whole)), rot(picture(turned, whole))]).toEqual([30, 30]);
    // (the layout's turn, in the master's place)
    expect([rot(text('', turned, whole)), rot(picture('', turned, whole))]).toEqual([30, 30]);
    expect(rot(picture('<a:xfrm rot="0"/>', turned, whole))).toBe(0);
    expect(Math.round(picture('', turned, whole).x1)).toBe(100);
  });
});

describe('SI Project', () => {
  it('says that an old-style .doc has a password, and what to do', async () => {
    const wd = new Uint8Array(512); wd[0] = 0xec; wd[1] = 0xa5; wd[0x0b] = 1;
    const locked = writeCfb([['WordDocument', wd], ['1Table', new Uint8Array(512)]]);
    for (const { error } of [await readFile('paper.doc', locked), await readSiFile('si.doc', locked)]) { expect(error).toMatch(/password/); expect(error).toMatch(/\.docx/); }
    wd[0x0b] = 0;
    const open = writeCfb([['WordDocument', wd], ['1Table', new Uint8Array(512)]]);
    for (const { error } of [await readFile('paper.doc', open), await readSiFile('si.doc', open)]) expect(error).not.toMatch(/password/);
  });

  describe('Spelling', () => {
    beforeAll(() => {
      const g = globalThis as unknown as Record<string, unknown>;
      g.CSS = { highlights: new Map() };
      g.Highlight = class extends Set<Range> {};
    });
    it('leaves the project\'s words to the project: Document gives the speller My Dictionary again', async () => {
      const { dm } = await docMode({ ...newDocument(), runs: [{ text: 'zorbix' }] });
      const check = () => (dm as unknown as { checks(): unknown }).checks();
      check();
      await new Promise((r) => setTimeout(r, 10));
      check();
      const mine = [...typingPrefs.dictionary];
      expect(speller.sets.at(-1)).toEqual(mine);
      speller.one.setPersonal([...mine, 'zorbix']);
      check();
      expect(speller.sets.at(-1)).toEqual(mine);
      const n = speller.sets.length;
      check();
      expect(speller.sets.length).toBe(n);
    }, 60_000);
    it('knows the project\'s dictionary again after another editor gave the speller only My Dictionary', async () => {
      const box = document.createElement('div');
      box.className = 'si-rich'; box.textContent = 'zorbix';
      document.body.append(box);
      setSiDictionary({ words: ['zorbix'], readOnly: false, add: async () => true });
      checkSpelling(box);
      await new Promise((r) => setTimeout(r, 10));
      expect(speller.sets.at(-1)).toEqual(['zorbix']);
      (await loadSpeller())!.setPersonal([]);
      checkSpelling(box);
      expect(speller.sets.at(-1)).toEqual(['zorbix']);
      // (and is given it once, not at every check)
      const n = speller.sets.length;
      checkSpelling(box);
      expect(speller.sets.length).toBe(n);
      box.remove();
    });
  });
});
