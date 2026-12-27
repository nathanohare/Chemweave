// @vitest-environment jsdom
//
// What a sweep of the release found in the spreadsheet and the Office files (coordinators #2570), and HTML put in an SI
// text box after someone else's changes came in (coordinators #2571). Every file is built in the test, none made by another
// program. No chemistry values: the only structure is a repeat group written out by hand.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { plainText } from '../src/richtext';
import { listInfo } from '../src/text/paragraphs';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { readRtf } from '../src/io/rtf';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type DeckData } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { structureAltText, isMadeAlt } from '../src/io/ooxml';
import { moveFormula, type Mover } from '../src/io/xlsx-relocate';
import { fInvTail, fTail } from '../src/sheet/stats';
import { isPercent, percentEntry, percentToEdit } from '../src/sheet/values';
import * as siMode from '../src/ui/si-mode';
import { SiRichBox } from '../src/ui/si-rich';
import { rig, stubBrowser } from './review-batch12-harness';

beforeEach(() => {
  stubBrowser();
  vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} closePath() {} arc() {} rect() {} ellipse() {} quadraticCurveTo() {} bezierCurveTo() {} addPath() {} });
});
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// ODF 1.3 Part 3, 16.31 and 5.3.6: a list style has ten levels
describe('an OpenDocument list of ten levels', () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
  const LIST = `<text:list-style style:name="L1">${Array.from({ length: 10 }, (_, i) => `<text:list-level-style-number text:level="${i + 1}" style:num-format="1" style:num-suffix="."/>`).join('')}</text:list-style>`;
  const open = (body: string) => readOdt(zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:automatic-styles>${LIST}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true],
  ])).doc;
  const numbered = (level: number, t: string) => `<text:numbered-paragraph text:list-id="a" text:style-name="L1" text:level="${level}"><text:p>${t}</text:p></text:numbered-paragraph>`;
  const nested = (depth: number, inner: string): string => (depth ? `<text:list text:style-name="L1"><text:list-item>${nested(depth - 1, inner)}</text:list-item></text:list>` : inner);

  it('opens, its tenth level at the last one there is here', async () => {
    for (const body of [numbered(1, 'One') + numbered(10, 'Deep') + numbered(10, 'Next'), `${nested(1, '<text:p>One</text:p>')}${nested(9, '<text:list text:style-name="L1"><text:list-item><text:p>Deep</text:p></text:list-item><text:list-item><text:p>Next</text:p></text:list-item></text:list>')}`]) {
      const doc = open(body);
      expect(plainText(doc.runs)).toBe('One\nDeep\nNext');
      expect(doc.paras.map((p) => [p.list, p.level ?? 0])).toEqual([['number', 0], ['number', 8], ['number', 8]]);
      expect(listInfo(doc.paras).map((x) => x.n)).toEqual([1, 1, 2]);
      expect(plainText(readOdt(await writeOdt(doc)).doc.runs)).toBe('One\nDeep\nNext');
    }
    // (the ninth level goes on with its own number after a tenth)
    expect(listInfo(open(numbered(1, 'One') + numbered(9, 'A') + numbered(10, 'Deep') + numbered(9, 'B')).paras).map((x) => x.n)).toEqual([1, 1, 1, 2]);
  });
});

// ECMA-376 Part 2, 6.5 (relationships): each part's list of what it uses is a part of its own; Part 1, 20.1.6.9: a theme's
// fills can be pictures, named through it
describe('a PowerPoint file whose Handout Master\'s theme has a damaged list of parts', () => {
  it('opens without that theme', async () => {
    const bar = '<p:sp><p:nvSpPr><p:cNvPr id="90" name="Bar"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="91440"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>';
    const master = { ...Deck.blank(new Doc()).master, notesHF: { header: 'Example Lab', footer: '', date: false, pageNumbers: true } };
    const bytes = await writePptx({ size: Deck.blank(new Doc()).size, master, slides: [{ id: 1, layout: 'blank', doc: new Doc(), notes: '' }] } as DeckData, { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } });
    const files = Object.fromEntries(Object.entries(unzipSync(bytes)).map(([p, b]) => [p, /\.xml$/.test(p) ? strToU8(strFromU8(b).replace(/<p:custDataLst>.*?<\/p:custDataLst>/gs, '')) : b]));
    const change = (p: string, from: string, to: string) => { const x = strFromU8(files[p]); expect(x, p).toContain(from); files[p] = strToU8(x.replace(from, to)); };
    change('ppt/handoutMasters/handoutMaster1.xml', '</p:spTree>', `${bar}</p:spTree>`);
    change('ppt/theme/theme3.xml', '<a:bgFillStyleLst>', '<a:bgFillStyleLst><a:blipFill xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><a:blip r:embed="rId1"/><a:stretch/></a:blipFill>');
    files['ppt/theme/_rels/theme3.xml.rels'] = strToU8('<Relationships');
    const got = readPptx(zipSync(files));
    expect(got.slides).toHaveLength(1);
    expect(got.master.handoutMasterShapes).toHaveLength(1);
    expect(got.master.handoutTheme).toBeUndefined();
  });
});

describe('a chemistry formula whose own row Excel took out after its cell went elsewhere', () => {
  it('is not put back with a block that may be wrong', () => {
    // (Excel took out row 7, 0-based 6. The formula was in it, and its value is in row 3 now: sorted there, its block went with
    // it; cut and pasted there, it stayed. Nothing in the file says which)
    const listed = (r: number) => (r === 6 ? null : r > 6 ? r - 1 : r);
    const took: Mover = { row: listed, col: (c) => c, rowGone: (r) => r === 6, colGone: () => false, rowListed: listed };
    const put = (f: string) => moveFormula(f, 'Calc', { row: 6, col: 1 }, { row: 2, col: 1 }, took, true, false, 'gone');
    expect(put('=SUMPRODUCT(MW(A5:A7))')).toBeNull();
    expect(put('=SUMPRODUCT(MW(A$5:A7))')).toBeNull();
    // (fixed rows are where the grid lists them either way)
    expect(put('=SUMPRODUCT(MW(A$2:A$9))')).toBe('=SUMPRODUCT(MW(A$2:A$8))');
  });
});

describe('the F distribution with very many degrees of freedom', () => {
  it('gives its value for a chance without a long wait', () => {
    // (the median: 1 as both degrees of freedom grow alike, NIST/SEMATECH e-Handbook of Statistical Methods, 1.3.6.6.5: F is a ratio of two like averages)
    const t = performance.now();
    for (let i = 0; i < 3; i++) expect(fInvTail(0.5, 1e18, 1e18 + i * 1e14)).toBeCloseTo(1, 8);
    expect(performance.now() - t).toBeLessThan(1000);
    // (and it is the value with that chance, at every size)
    // (far out too, where a step by the chance itself gets only a little nearer)
    for (const [a, b] of [[1e6, 1e4], [1e4, 1e6], [1e7, 1e7]]) for (const p of [1e-200, 1e-300]) expect(fTail(fInvTail(p, a, b), a, b) / p).toBeCloseTo(1, 6);
    for (const [a, b] of [[1, 1], [3, 7], [2, 1e6], [1e6, 1e6], [1e10, 5]]) for (const p of [1e-12, 0.01, 0.3, 0.5, 0.99]) expect(fTail(fInvTail(p, a, b), a, b) / p).toBeCloseTo(1, 9);
  });
});

// ECMA-376 Part 1, 18.8.31: a section with a condition is for the numbers that meet it
describe('a number format with conditions, one part of it a percentage', () => {
  it('edits and takes a number as the part that shows it does', () => {
    const f = '[<=1]0.0%;General';
    expect([isPercent(f, 0.5), isPercent(f, 5)]).toEqual([true, false]);
    expect(percentToEdit('5', f)).toBeNull();
    expect(percentToEdit('0.5', f)).toBe('50%');
    // (none of the conditions met: the first part shows it)
    expect(isPercent('[<=1]0.0%;[>5]0', 3)).toBe(true);
    expect(percentEntry('25', '[>=10]0;0.0%')).toBe('25');
  });
});

describe('Format Painter with merged cells over cells that hold values', () => {
  it('says that the values are still there, as in Excel', async () => {
    for (const how of ['painter', 'paste']) {
      const clip: { own?: string; text?: string } = {};
      const g = rig(['Sheet1'], { writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; }, readCells: async () => clip } as never), s = g.wb.sheets[0];
      const select = (r1: number, c1: number, r2 = r1, c2 = c1) => g.mode.view.select({ r1, c1, r2, c2 }, { r: r1, c: c1 });
      g.wb.edit('fill', () => { s.setInput(0, 0, 'Head'); s.setInput(4, 3, '1'); s.setInput(4, 4, '2'); s.setMerges([{ r1: 0, c1: 0, r2: 0, c2: 1 }]); });
      select(0, 0, 0, 1);
      await g.mode.copy();
      const block = g.mode.pickFormats()!, go = async () => { if (how === 'paste') await g.mode.paste(null, 'formats'); else g.mode.paintFormats(block); };
      // (over empty cells: nothing to say)
      select(8, 3);
      await go();
      expect(g.flashes.join(), how).not.toContain('merged cells now cover');
      select(4, 3);
      await go();
      expect(s.merges, how).toContainEqual({ r1: 4, c1: 3, r2: 4, c2: 4 });
      expect(s.cell(4, 4)?.input, how).toBe('2');
      expect(g.flashes.join(), how).toContain('merged cells now cover other values');
    }
  });
});

// ChemAxon Extended SMILES: "Sg:n:<atoms>:<label>:ht" is a structural repeat unit
describe('the alt text of a polymer\'s picture', () => {
  it('says that it is a polymer, not the molecule with one of each unit', () => {
    const t = structureAltText('CCCC |Sg:n:1,2:n:ht|');
    expect(t).toBe('Chemical structure (SMILES): CCCC, a polymer with each repeat unit written once');
    expect(isMadeAlt(t)).toBe(true);
    expect(structureAltText('C[C@H](O)CC |&1:1,Sg:n:3:n:ht|')).toBe('Chemical structure (SMILES): C[C@H](O)CC, racemic, a polymer with each repeat unit written once');
  });
});

// RTF 1.9.1, Conventions of an RTF Reader: a control word ends at anything but a letter, a digit or the hyphen of a negative number
describe('a hyphen right after an RTF control word', () => {
  it('is text when no number follows it', () => {
    const text = (s: string) => plainText(readRtf(strToU8(`{\\rtf1\\ansi ${s}}`)).doc.runs);
    expect(text('Cl{\\super-} and\\b- item\\b0- x\\par')).toBe('Cl- and- item- x');
    // (nor in what stands in for a character in programs without Unicode)
    expect(text('a\\uc1\\u8211\\b-x\\par')).toBe('a–-x');
    // (a negative number is still the word's)
    expect(text('a\\up-6 b\\par')).toBe('ab');
  });
});

describe('HTML dropped on an SI text box while someone else\'s changes come in', () => {
  it('is cleaned as a paste is before it is put in', () => {
    const put: [string, string][] = [];
    document.execCommand = ((command: string, _: boolean, text: string) => { put.push([command, text]); return true; }) as never;
    const box = new SiRichBox('Text', {} as never);
    document.body.append(box.el);
    Object.defineProperty(box.el, 'isContentEditable', { value: true });
    const event = (html: string, text: string) => ({ inputType: 'insertFromDrop', target: box.el, data: null, dataTransfer: { getData: (t: string) => (t === 'text/html' ? html : text) } }) as unknown as InputEvent;
    const again = (siMode as { typedAgain?: (e: InputEvent) => (() => void) | null }).typedAgain!;
    again(event('<p>a <b>bold</b><img src="x" onerror="alert(1)"><a href="javascript:alert(1)">link</a></p>', 'a boldlink'))!();
    expect(put).toEqual([['insertHTML', 'a <b>bold</b>link']]);
    put.length = 0;
    // (nothing left of it: its plain text)
    again(event('<img src="x" onerror="alert(1)">', 'plain'))!();
    expect(put).toEqual([['insertText', 'plain']]);
  });
});
