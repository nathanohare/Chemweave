// @vitest-environment jsdom
//
// Lows left over from fixes of Word, PowerPoint and equation text. Every file here is built in the test itself (simulated, not made by Word or
// PowerPoint); the markup follows ECMA-376 Part 1 and [MS-DOC]. The ions are textbook ones, written as IUPAC's Red Book 2005 (IR-3.4) has them.
import { docMode } from './doc-mode-harness';
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { newDocument, objectRun, type DocText, type Float } from '../src/document/document';
import type { DocFile } from '../src/document/doc-file';
import { mathText } from '../src/document/math';
import { Deck } from '../src/deck/deck';
import type { Vec } from '../src/geom';
import { readDoc } from '../src/io/doc-binary';
import { readDocx } from '../src/io/docx-read';
import { writeDocx } from '../src/io/docx-write';
import { writeXlsx } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { Doc } from '../src/model';
import { chargeDigitEdits, sureCharges } from '../src/text/charge-digits';
import { bulletIn } from '../src/text/paragraphs';
import { SiPreview } from '../src/ui/si-preview';
import { makeDoc, sprm } from './doc-binary-maker';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const LINK = 'https://example.org/box', TEXT_LINK = 'https://example.org/text';

describe('a link in a text box behind the text of the Live Preview', () => {
  it('gives way to a link of the text over it', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const pv = new SiPreview(host, { flash: () => {}, labelOf: () => 'Text', read: async () => '', write: async () => {}, refresh: () => {}, hoverSource: () => {}, pick: () => {} } as never);
    const doc = {
      ...newDocument(), runs: [objectRun(1, {}), { text: 'Text over the box here', link: TEXT_LINK }, { text: ' and plain text after it' }], paras: [{}],
      objects: { 1: { kind: 'textbox', runs: [{ text: 'box link '.repeat(12), link: LINK }], w: 400, float: { wrap: 'behind', x: 0, y: -3.6 } } },
    } as unknown as DocText;
    pv.show({ compiled: { doc, sources: [], blocks: [], notes: [], custom: [] }, key: 'whole', owner: {}, editable: true } as never);
    const priv = pv as never as { file: DocFile; view: { toDoc(x: number, y: number): Vec }; linkAtPointer(e: MouseEvent): string | null };
    const lay = priv.file.layout(), line = lay.text.lines[0], box = lay.objects.find((o) => o.id === 1)!;
    const link = (x: number) => { priv.view.toDoc = () => ({ x, y: line.y - 3 }); return priv.linkAtPointer(new MouseEvent('click')); };
    expect(link(box.x + 30)).toBe(TEXT_LINK);
    // (where the text over it has none, the box's own)
    expect(link(line.pieces.at(-1)!.x + 60)).toBe(LINK);
  }, 60_000);
});

describe('a group of figures dragged past the edge of its page', () => {
  const SRC = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
  const pic = (x: number, y = 0) => ({ kind: 'picture', src: SRC, w: 100, h: 80, px: { w: 100, h: 80 }, float: { wrap: 'front', x, y, group: 1 } as Float });
  it('keeps its spacing', async () => {
    const { dm, f } = await docMode({ runs: [objectRun(5, {}), objectRun(6, {}), { text: Array.from({ length: 20 }, (_, i) => `Line ${i + 1}`).join('\n') }], objects: { 5: pic(0), 6: pic(150, 20) }, paras: Array.from({ length: 20 }, () => ({})) } as never);
    const at = (id: number) => f.layout().objects.find((o) => o.id === id)!;
    const { view } = dm as never as { view: { scroller: HTMLElement; toDoc(x: number, y: number): Vec } };
    view.toDoc = (x, y) => ({ x, y });
    view.scroller.setPointerCapture = () => {};
    for (const k of ['clientWidth', 'clientHeight']) Object.defineProperty(view.scroller, k, { value: 5000, configurable: true });
    const send = (kind: string, p: Vec) => view.scroller.dispatchEvent(new MouseEvent(kind, { bubbles: true, button: 0, clientX: p.x, clientY: p.y }));
    const o = at(5), from = { x: o.x + 50, y: o.y + 40 }, to = { x: from.x + 400, y: from.y + 60 };
    send('pointerdown', from);
    send('pointermove', { x: from.x + 100, y: from.y + 5 });
    send('pointermove', to);
    send('pointerup', to);
    const pg = f.layout().pages[0];
    expect(at(6).x + 100).toBeLessThanOrEqual(pg.x + pg.setup.w + 0.5);
    expect(at(6).x - at(5).x).toBeCloseTo(150, 0);
    expect(at(6).y - at(5).y).toBeCloseTo(20, 0);
  }, 60_000);
  it('is not moved up or down on the printed page where no pages show', async () => {
    const down = (x: number, y: number) => { const p = pic(x, y); return { ...p, float: { ...p.float, yFrom: 'page' } }; };
    const { dm, f } = await docMode({ runs: [objectRun(5, {}), objectRun(6, {}), { text: 'Line' }], objects: { 5: down(0, 400), 6: down(150, 420) }, paras: [{}] } as never);
    f.view = { ...f.view, kind: 'draft' };
    const priv = dm as never as { reanchor(id: number, others: number[], dragged: unknown): void };
    const boxes = f.layout().objects.map((o) => ({ id: o.id, x: o.x + 900, y: o.y }));
    priv.reanchor(5, [6], boxes);
    expect([5, 6].map((id) => (f.t.objects[id] as { float: Float }).float.y)).toEqual([400, 420]);
  }, 60_000);
});

describe('Raise Charge Digits', () => {
  const raised = (t: string) => chargeDigitEdits(t, () => false).map((e) => t[e.start]).join('');
  it('leaves the count and bond of a metal before a ligand or a bridge', () => {
    for (const t of ['Rh2-(cod)2', '[Rh2-{P(OMe)3}4]', '[Rh2-μ-Cl2]', 'Fe2-μ-OH', 'Co2-(CO)8', '[Rh(cod)Cl]2-(BINAP)', 'Au25-(SR)18']) expect(raised(t), t).toBe('');
    // (a complex ion with its state is one)
    expect(raised('[PtCl4]2-(aq)')).toBe('2-');
    // (an ion with its state is one)
    expect([raised('Ca2+(aq)'), raised('SO42-(aq)'), raised('[Rh(cod)2]2+ and SO42-')]).toEqual(['2+', '2-', '2+2-']);
    // (a ligand named as a state is, with its number after it, is a ligand)
    expect(raised('[Mo2-(l)4]')).toBe('');
  });
  it('raises an ion with its state inside a bracket in a label', () => {
    expect([...sureCharges('[SO42-(aq)]')].sort((a, b) => a - b)).toEqual([4, 5]);
    expect([sureCharges('[SO42-(aq, 1 M)]').size, sureCharges('[Rh2-(cod)2]').size]).toEqual([2, 0]);
  });
});

describe('an equation as plain text', () => {
  it('tells a power of a power from one with a power in it', () => {
    expect([mathText('{x^2}^3'), mathText('x^{2^3}'), mathText('x^2'), mathText('K_{a}')]).toEqual(['(x^2)^3', 'x^(2^3)', 'x^2', 'K_a']);
    expect([mathText('{ab^2}^3'), mathText('{x+y}^2'), mathText('\\mathrm{Ca}^{2+}'), mathText('10^{-3}')]).toEqual(['(ab^2)^3', '(x + y)^2', 'Ca^2+', '10^−3']);
  });
  it('takes no longer for each level of powers in powers', () => {
    const d = 60, from = performance.now();
    for (const x of ['x', 'x+1']) expect(mathText('{a'.repeat(d) + x + '}^2'.repeat(d)).match(/\^2/g)).toHaveLength(d);
    // (doubling at each level, 30 of them would take minutes)
    expect(performance.now() - from).toBeLessThan(2000);
  });
});

// ---------------------------------------------------------------- Word

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PK = 'http://schemas.openxmlformats.org/package/2006';
const wordFile = (body: string) => zipSync({
  '[Content_Types].xml': strToU8(`<Types xmlns="${PK}/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`),
  '_rels/.rels': strToU8(`<Relationships xmlns="${PK}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`),
  'word/document.xml': strToU8(`<w:document xmlns:w="${W}"><w:body>${body}<w:sectPr/></w:body></w:document>`),
});
describe('Word files', () => {
  it('keep the superscript of a page number and a date', async () => {
    const up = '<w:rPr><w:vertAlign w:val="superscript"/></w:rPr>';
    const field = (code: string, shown: string) => `<w:r>${up}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${up}<w:instrText> ${code} </w:instrText></w:r><w:r>${up}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${up}<w:t>${shown}</w:t></w:r><w:r>${up}<w:fldChar w:fldCharType="end"/></w:r>`;
    const { doc } = await readDocx(wordFile(`<w:p><w:r><w:t>x</w:t></w:r>${field('PAGE', '1')}<w:r><w:t>y</w:t></w:r>${field('DATE \\@ "yyyy"', '2026')}</w:p>`));
    expect(doc.runs.map((r) => !!r.sup)).toEqual([false, true, false, true]);
    const again = await readDocx(await writeDocx(doc, { async picture() { return null; } }));
    expect(again.doc.runs.map((r) => !!r.sup)).toEqual([false, true, false, true]);
    // (the look of what shows, not of the field's own marks)
    const shown = await readDocx(wordFile(`<w:p>${field('PAGE', '1').replace(up, '').replace(up, '').replace(up, '')}</w:p>`));
    expect(shown.doc.runs.map((r) => !!r.sup)).toEqual([true]);
  });
  it('of the older kind keep their index entries and marked citations', () => {
    const { doc } = readDoc(makeDoc([
      { text: 'Aspirin\x13 XE "aspirin:synthesis" \\b \x15 is an ester.\r' },
      { text: 'One\x0bTwo\x13 XE "second line" \x15\r' },
      { text: 'Case\x13 TA \\l "Smith v. Jones" \\s "Smith" \\c 1 \x15\r' },
      { text: '\x13 IF 1 = 1 "\x13 XE "not text" \x15" \x14shown\x15\r' },
    ]));
    expect(doc.runs.map((r) => r.text).join('')).toBe('Aspirin is an ester.\nOne\nTwo\nCase\nshown');
    expect(doc.paras.map((p) => p.xe?.map((x) => [x.main, x.sub, !!x.bold]))).toEqual([[['aspirin', 'synthesis', true]], undefined, [['second line', undefined, false]], undefined, undefined]);
    expect(doc.paras[3].ta?.[0]).toMatchObject({ short: 'Smith' });
  });
  it('of the older kind keep the signs of an index entry', () => {
    const at = 'x\x13 XE "'.length;
    // (a non-breaking hyphen is 1E, [MS-DOC] 2.4.1; sprmCFRMarkDel, 0x0800: the word deleted)
    const { doc } = readDoc(makeDoc([{ text: 'x\x13 XE "Diels\x1eAlder" \x15\r' }, { text: 'x\x13 XE "gonenew" \x15\r', runs: [[at, at + 4, sprm(0x0800, 1)]] }]));
    expect(doc.paras.map((p) => p.xe?.map((e) => e.main))).toEqual([['Diels\u2011Alder'], ['new']]);
  });
  it('and their lists show the box, circle and square bullets of Wingdings', () => {
    // (the font's letters 6C, 6E, 6F, 71, 76 and A8: Unicode's mapping of Wingdings, L2/11-344)
    expect(['\uf06c', '\uf06e', '\uf06f', '\uf071', '\uf076', '\uf0a8', '\uf0fe', 'o'].map((c) => bulletIn(c, 'Wingdings'))).toEqual(['●', '■', '□', '❑', '❖', '□', '☑', '□']);
    // (Symbol's diamond and Courier New's o are not Wingdings')
    expect([bulletIn('\uf0a8', 'Symbol'), bulletIn('o', 'Courier New'), bulletIn('\uf0b7', 'Symbol')]).toEqual(['◆', '○', '•']);
  });
});

// ---------------------------------------------------------------- PowerPoint

const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: { x1: b.x1 - 1, y1: b.y1 - 1, x2: b.x2 + 1, y2: b.y2 + 1 } } : null; },
  async svgToPng() { return PNG; },
};
async function saved(change: (deck: Deck) => Partial<DeckData> = () => ({})): Promise<Uint8Array> {
  const deck = Deck.blank(new Doc());
  return writePptx({ size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc: new Doc(), notes: '' }], ...change(deck) } as unknown as DeckData, opts);
}
describe('an Excel file', () => {
  it('has every cell’s text size within Excel’s limits', async () => {
    const wb = new Workbook();
    wb.sheet.setInput(0, 0, 'a');
    wb.sheet.setInput(1, 0, 'b');
    wb.sheet.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { size: 0.5 });
    wb.sheet.patchStyle({ r1: 1, c1: 0, r2: 1, c2: 0 }, { size: 900 });
    const x = strFromU8(unzipSync(await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => null }))['xl/styles.xml']);
    // (1 to 409 points: Excel specifications and limits)
    expect([...x.matchAll(/<sz val="([^"]+)"/g)].map((m) => Number(m[1])).filter((n) => !(n >= 1 && n <= 409))).toEqual([]);
  });
});
describe('PowerPoint files', () => {
  it('have every size of the master within PowerPoint’s limits', async () => {
    const files = unzipSync(await saved((deck) => ({ master: { ...deck.master, titleSize: 0.4, bodySize: Number.NaN, footerSize: 9000, subtitleSize: 0.2 } })));
    const sizes = Object.keys(files).filter((n) => /slide(Master|Layout)s\/[^/]+\.xml$/.test(n)).flatMap((n) => [...strFromU8(files[n]).matchAll(/ sz="([^"a-z]+|NaN)"/g)].map((m) => Number(m[1])));
    // (ST_TextFontSize: 100 to 400000, ECMA-376 Part 1, 20.1.10.68)
    expect(sizes.filter((n) => !(n >= 100 && n <= 400_000))).toEqual([]);
    expect(Math.max(...sizes)).toBe(400_000);
  });
  it('count in a section only the slides read, where one slide is listed too many times', async () => {
    const files = unzipSync(await saved()), P = 'ppt/presentation.xml', S = 'ppt/slides/slide1.xml';
    // (a slide of 3.5 MB: there is room to read it once more, not twice)
    files[S] = strToU8(strFromU8(files[S]).replace('</p:sld>', `<!--${'x'.repeat(3_500_000)}--></p:sld>`));
    const rid = /<p:sldId id="256" r:id="([^"]+)"/.exec(strFromU8(files[P]))![1];
    files[P] = strToU8(strFromU8(files[P]).replace('</p:sldIdLst>', `<p:sldId id="900" r:id="${rid}"/><p:sldId id="901" r:id="${rid}"/></p:sldIdLst>`).replace('</p:presentation>', '<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">' +
      '<p14:section name="One" id="{11111111-0000-0000-0000-000000000001}"><p14:sldIdLst><p14:sldId id="256"/><p14:sldId id="900"/><p14:sldId id="901"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst></p:presentation>'));
    const got = readPptx(zipSync(files));
    expect(got.slides.length).toBe(2);
    expect(got.sections?.map((s) => s.count)).toEqual([2]);
  }, 60_000);
});
