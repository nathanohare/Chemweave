// @vitest-environment jsdom
//
// The list of the What's New and User Guide windows, TLC stains, a Rich Text file with a line break first, and the
// height of an OpenDocument header, coordinators #2768 and #2786. Control words: Rich Text Format Specification 1.9.1
// (Microsoft, 2008); OpenDocument 1.3 (OASIS), part 3. (no source needed: the Rf values are made up)
import { afterEach, describe, expect, it, vi } from 'vitest';
import { strToU8 } from 'fflate';
import { WhatsNewWindow } from '../src/ui/whats-new-window';
import { newCompound, parseData, parseRf } from '../src/si/si-import';
import { readDocumentFile } from '../src/io/doc-files';
import { isRtf } from '../src/io/doc-sniff';
import { readOdt, zipFiles } from '../src/io/odt';
import { TLC_VISUALIZATION } from '../src/si/fields';
import { chunkText } from '../src/io/alt-chunk';

afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe('A guide window with little room', () => {
  it('shows its list as a row over the page, and beside it again once there is room', async () => {
    const seen: (() => void)[] = [];
    vi.stubGlobal('ResizeObserver', class { constructor(fn: () => void) { seen.push(fn); } observe() {} });
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ versions: [{ version: '0.1.2', date: '2026-01-02', changes: [[0, 'Canvas: a tool.']] }] })));
    const w = new WhatsNewWindow(() => {});
    expect(await w.open({ upTo: '0.1.2', after: '' })).toBe(true);
    const el = document.querySelector<HTMLElement>('.whats-new')!;
    const at = (width: number) => { Object.defineProperty(el, 'clientWidth', { value: width, configurable: true }); for (const f of seen) f(); return el.classList.contains('narrow'); };
    expect([at(400), at(900), at(380)]).toEqual([true, false, true]);
    // (hidden, it has no width: left as it was)
    expect(at(0)).toBe(true);
    expect(el.querySelector('.wn-all')?.textContent).toBe('All Release Notes');
  });
});

describe('An Rf value', () => {
  it('is read with its stain, named with “visualized with” or without brackets', () => {
    expect(parseRf('Rf = 0.35 (20% EtOAc/hexanes, visualized with UV)')).toEqual({ value: '0.35', eluent: '20% EtOAc/hexanes', visualization: 'UV' });
    expect(parseRf('Rf = 0.35 (20% EtOAc/hexanes), stained with KMnO4')).toEqual({ value: '0.35', eluent: '20% EtOAc/hexanes', visualization: 'KMnO4' });
    expect(parseRf('Rf = 0.35; UV')).toEqual({ value: '0.35', visualization: 'UV' });
    expect(parseRf('Rf 0.35, UV, KMnO4 stain.')).toEqual({ value: '0.35', visualization: 'UV, KMnO4 stain' });
    // (what is no stain is not taken for one)
    expect(parseRf('Rf = 0.35; white solid')).toEqual({ value: '0.35' });
    expect(parseRf('Rf = 0.35 (visualized as a blue spot)')).toEqual({ value: '0.35', eluent: 'visualized as a blue spot' });
  });
  it('is read with every stain this program offers, and with stains named together or by how they are put on', () => {
    for (const stain of TLC_VISUALIZATION) {
      expect(parseRf(`Rf = 0.35 (10% EtOAc/hexanes; ${stain})`), stain).toEqual({ value: '0.35', eluent: '10% EtOAc/hexanes', visualization: stain });
      expect(parseRf(`Rf = 0.35 (10% EtOAc/hexanes), ${stain}`), stain).toEqual({ value: '0.35', eluent: '10% EtOAc/hexanes', visualization: stain });
    }
    const seen = (t: string) => parseRf(`Rf = 0.35 (hexanes; ${t})`);
    for (const [t, stain] of [['visualized by UV light, then stained with KMnO4', 'UV light, KMnO4'], ['visualized with CAM and UV', 'CAM and UV'], ['visualized with a UV lamp', 'UV lamp'],
      ['stain: KMnO4', 'KMnO4'], ['visualized with ninhydrin spray', 'ninhydrin spray'], ['UV, visualized with UV', 'UV']]) expect(seen(t), t).toEqual({ value: '0.35', eluent: 'hexanes', visualization: stain });
  });
  it('leaves what follows it alone when that is no stain', () => {
    for (const t of ['UV (MeOH) λmax 254 nm', 'UV-Vis (CH2Cl2): λmax = 350 nm.', 'uvula']) expect(parseRf(`Rf = 0.35; ${t}`), t).toEqual({ value: '0.35' });
    expect(parseRf('Rf = 0.35 (hexanes), UV/KMnO4.')).toEqual({ value: '0.35', eluent: 'hexanes', visualization: 'UV/KMnO4' });
    expect(parseRf('Rf = 0.35 (hexanes); UV 254/366 nm')).toEqual({ value: '0.35', eluent: 'hexanes', visualization: 'UV 254/366 nm' });
    // (what no box holds is shown with the unrecognized text)
    const read = (t: string) => { const c = newCompound('1', 'x'); parseData(t, c); return [c.values.rf, c.unrecognised]; };
    expect(read('Rf = 0.35 (hexanes); UV–vis (MeOH) λmax = 350 nm.')).toEqual([{ value: '0.35', eluent: 'hexanes' }, ['UV–vis (MeOH) λmax = 350 nm']]);
    expect(read('Rf = 0.35 (hexanes), UV, KMnO4, blue spot.')).toEqual([{ value: '0.35', eluent: 'hexanes', visualization: 'UV, KMnO4' }, ['blue spot']]);
    expect(read('Rf = 0.35 (hexanes), UV.')).toEqual([{ value: '0.35', eluent: 'hexanes', visualization: 'UV' }, []]);
    expect(parseRf('Rf = 0.35; UV. Colorless oil.')).toEqual({ value: '0.35', visualization: 'UV' });
    expect(parseRf('Rf = 0.35 (hexanes), visualized under UV, white solid')).toEqual({ value: '0.35', eluent: 'hexanes', visualization: 'UV' });
  });
});

describe('A Rich Text file', () => {
  it('opens when a line break stands before or after its first brace', async () => {
    for (const head of ['{\r\n\\rtf1', '\r\n{\\rtf1', '\u00ef\u00bb\u00bf{\n\\rtf1']) {
      const { doc } = await readDocumentFile(Uint8Array.from(`${head}\\ansi One\\par}`, (c) => c.charCodeAt(0)), 'a.rtf');
      expect(doc.runs.map((r) => r.text).join('')).toBe('One');
    }
  });
  it('opens after any number of line breaks or spaces, on its own or inside a Word file, and a space after its first brace makes it none', () => {
    const bytes = (t: string) => Uint8Array.from(t, (c) => c.charCodeAt(0));
    for (const head of ['\r\n'.repeat(20), ' '.repeat(3000)]) {
      const got = chunkText(bytes(`${head}{\\rtf1\\ansi One\\par}`), () => { throw new Error('not a .docx'); }, () => {});
      expect(typeof got === 'object' && got && 'runs' in got ? got.runs.map((r) => r.text).join('') : got).toBe('One');
    }
    expect(isRtf(bytes('{ \\rtf1 One}'))).toBe(false);
  });
});

const NS = 'office style text table xsl-fo-compatible:fo svg-compatible:svg'.split(' ').map((k) => { const [n, p] = k.split(':'); return `xmlns:${p ?? n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`; }).join(' ');
const odt = (header: string) => zipFiles([
  ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
  ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:body><office:text><text:p>Body</text:p></office:text></office:body></office:document-content>`), true],
  ['styles.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NS}><office:styles/><office:automatic-styles><style:page-layout style:name="L"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin="72pt"/><style:header-style/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="L"><style:header>${header}</style:header></style:master-page></office:master-styles></office:document-styles>`), true],
]);

describe('An OpenDocument header', () => {
  it('takes the height of its lists and tables too, so the text starts below them', () => {
    const top = (header: string) => readOdt(odt(header)).doc.page.top, p = '<text:p>Line</text:p>';
    // (12 pt lines, 1.15 of that tall)
    const lines = (n: number) => 72 + n * 13.8;
    expect(top(p.repeat(3))).toBeCloseTo(lines(3), 1);
    expect(top(`<text:list>${`<text:list-item>${p}</text:list-item>`.repeat(3)}</text:list>`)).toBeCloseTo(lines(3), 1);
    // (a row is as tall as its tallest cell)
    expect(top(`<table:table><table:table-column table:number-columns-repeated="2"/><table:table-row><table:table-cell>${p}${p}</table:table-cell><table:table-cell>${p}</table:table-cell></table:table-row><table:table-row><table:table-cell>${p}</table:table-cell><table:table-cell>${p}</table:table-cell></table:table-row></table:table>`)).toBeCloseTo(lines(3), 1);
    // (a row with nothing in it takes nothing away, a merged cell's lines are shared by its rows, and a numbered paragraph is a line)
    expect(top(`<table:table><table:table-row/></table:table>${p}`)).toBeCloseTo(lines(1), 1);
    const one = `<table:table-cell>${p}</table:table-cell>`;
    expect(top(`<table:table><table:table-column table:number-columns-repeated="2"/><table:table-row><table:table-cell table:number-rows-spanned="3">${p.repeat(3)}</table:table-cell>${one}</table:table-row>${`<table:table-row><table:covered-table-cell/>${one}</table:table-row>`.repeat(2)}</table:table>`)).toBeCloseTo(lines(3), 1);
    expect(top(`<text:numbered-paragraph>${p}</text:numbered-paragraph>`.repeat(3))).toBeCloseTo(lines(3), 1);
  });
});
