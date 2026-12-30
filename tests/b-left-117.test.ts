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
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { Doc } from '../src/model';
import { chargeDigitEdits, sureCharges } from '../src/text/charge-digits';
import { bulletIn } from '../src/text/paragraphs';
import { SiPreview } from '../src/ui/si-preview';
import { makeDoc } from './doc-binary-maker';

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
});

describe('Raise Charge Digits', () => {
  const raised = (t: string) => chargeDigitEdits(t, () => false).map((e) => t[e.start]).join('');
  it('leaves the count and bond of a metal before a ligand or a bridge', () => {
    for (const t of ['Rh2-(cod)2', '[Rh2-{P(OMe)3}4]', '[Rh2-μ-Cl2]', 'Fe2-μ-OH', 'Co2-(CO)8']) expect(raised(t), t).toBe('');
    // (an ion with its state is one)
    expect([raised('Ca2+(aq)'), raised('SO42-(aq)'), raised('[Rh(cod)2]2+ and SO42-')]).toEqual(['2+', '2-', '2+2-']);
  });
  it('raises an ion with its state inside a bracket in a label', () => {
    expect([...sureCharges('[SO42-(aq)]')].sort((a, b) => a - b)).toEqual([4, 5]);
    expect(sureCharges('[Rh2-(cod)2]').size).toBe(0);
  });
});

describe('an equation as plain text', () => {
  it('tells a power of a power from one with a power in it', () => {
    expect([mathText('{x^2}^3'), mathText('x^{2^3}'), mathText('x^2'), mathText('K_{a}')]).toEqual(['(x^2)^3', 'x^(2^3)', 'x^2', 'K_a']);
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
  it('and their lists show the box, circle and square bullets of Wingdings', () => {
    // (the font's letters 6C, 6E, 6F, 71 and A8: Unicode's mapping of Wingdings, L2/11-344)
    expect(['\uf06c', '\uf06e', '\uf06f', '\uf071', '\uf0a8', '\uf0fe', 'o'].map((c) => bulletIn(c, 'Wingdings'))).toEqual(['●', '■', '□', '❑', '□', '☑', '□']);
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
