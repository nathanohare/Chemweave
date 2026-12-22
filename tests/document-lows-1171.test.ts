// @vitest-environment jsdom
//
// Document mode: endnotes and the empty line in Outline, Convert
// Text to Table at the end of a document, Zotero's underline and small capitals, and Edit Link's list.

import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { DocLayouter } from '../src/document/doc-layout';
import { newDocument, noteStyle, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { hiddenParas, newOutline } from '../src/document/doc-views';
import { sectionsOf } from '../src/document/sections';
import { textToTable } from '../src/document/table-convert';
import { bibFromHtml } from '../src/document/zotero-live';
import { askLink } from '../src/ui/links-ui';
import { SheetCharts } from '../src/ui/sheet-chart-ui';
import { bibliography } from '../src/document/references';
import { readDocx, writeDocx } from '../src/io/docx';
import { readOdt, writeOdt } from '../src/io/odt';
import { readRtf, writeRtf } from '../src/io/rtf';
import { chartFromRange } from '../src/sheet/chart';
import { Workbook } from '../src/sheet/workbook';
import * as rt from '../src/richtext';
import type { ParaStyle } from '../src/model';

const clip = vi.hoisted(() => ({ refuse: '' }));
vi.mock('../src/io/clipboard', async (orig) => {
  const m = await orig<typeof import('../src/io/clipboard')>();
  const no = () => Promise.reject(clip.refuse);
  return { ...m, copySvg: (...a: Parameters<typeof m.copySvg>) => (clip.refuse ? no() : m.copySvg(...a)), copyPictureItems: (...a: Parameters<typeof m.copyPictureItems>) => (clip.refuse ? no() : m.copyPictureItems(...a)) };
});

const measure = (s: string, z: number) => s.length * z * 0.5;
const layouter = () => new DocLayouter({ measure, drawingSize: () => ({ w: 10, h: 10 }) });
const d = newDocument();
const n = runStyleOf(d.styles.Normal);
const N: ParaStyle = paraFromStyle(d.styles.Normal, {});
const H1: ParaStyle = paraFromStyle(d.styles.Heading1, {});
const note = (text: string, end = false) => ({ kind: 'note' as const, ...(end ? { end: true } : {}), runs: [{ ...runStyleOf(noteStyle(d)), text }] });

describe('Outline: notes numbered in text it hides', () => {
  const t: DocText = {
    ...d, paras: [H1, N, H1],
    runs: rt.normalizeRuns([{ ...n, text: 'One' }, objectRun(1, { ...n, sup: true }), { ...n, text: '\nBody' }, objectRun(2, { ...n, sup: true }), objectRun(3, { ...n, sup: true }), { ...n, text: '\nTwo' }]),
    objects: { 1: note('Shown.', true), 2: note('Hidden.', true), 3: note('Hidden footnote.') },
  };
  it('are not listed after the text; the others are', () => {
    const lay = layouter().layout(t, { hidden: hiddenParas(t, { ...newOutline(), level: 1 }), notesAtEnd: true });
    expect([...lay.notes.keys()]).toEqual([1]);
    expect([...layouter().layout(t, { hidden: new Set(), notesAtEnd: true }).notes.keys()].sort()).toEqual([1, 2, 3]);
  });
});

describe('Outline: Show First Line Only', () => {
  it('does not list a note numbered past the first line', () => {
    const t: DocText = { ...d, paras: [N], objects: { 1: note('Shown.', true), 2: note('Past it.', true) }, runs: rt.normalizeRuns([{ ...n, text: 'One' }, objectRun(1, { ...n, sup: true }), { ...n, text: ' word'.repeat(100) }, objectRun(2, { ...n, sup: true })]) };
    expect([...layouter().layout(t, { hidden: new Set(), firstLine: new Set([0]), notesAtEnd: true }).notes.keys()]).toEqual([1]);
  });
  it('lists every note where no paragraph is in view, as without it', () => {
    const t: DocText = { ...d, paras: [N], objects: { 1: note('One.', true) }, runs: rt.normalizeRuns([{ ...n, text: 'One' }, objectRun(1, { ...n, sup: true })]) };
    for (const firstLine of [undefined, new Set([0])]) expect([...layouter().layout(t, { hidden: new Set([0]), firstLine, notesAtEnd: true }).notes.keys()]).toEqual([1]);
  });
});

describe('a Continuous section with other margins than the one above it', () => {
  it('starts below what is on the page', () => {
    for (const [top, above] of [[20, 150], [150, 20]]) {
      const t: DocText = { ...d, page: { ...d.page, top: above }, runs: [{ ...n, text: 'A\tB\nC\tD\nEnd' }], paras: [N, N, { ...N, section: { kind: 'continuous', page: { ...d.page, top } } }] };
      const lay = layouter().layout(textToTable(t, 0, 1, { sep: 'tab', width: 400 }).t);
      const ys = lay.text.lines.map((l) => l.y);
      expect(lay.pages).toHaveLength(1);
      expect(ys).toEqual([...ys].sort((a, b) => a - b));
      const [last, end] = lay.text.lines.slice(-2);
      expect(end.y - end.ascent).toBeGreaterThanOrEqual(last.y - 0.01);
      expect(end.y - last.y).toBeLessThan(60);
    }
  });
});

describe('Convert Text to Table: sections', () => {
  const wide = { ...d.page, w: 842, h: 595 };
  const zones = (header: string) => ({ ...d.hf, header: ['', header, ''] as [string, string, string] });
  it('a break inside text at the end of the document keeps its section, with no page of its own after the table', () => {
    for (const kind of ['nextPage', 'continuous', 'oddPage'] as const) {
      const two = { ...d.page, cols: 2 }, hf = zones('Appendix');
      const t: DocText = { ...d, runs: [{ ...n, text: 'Intro\nA\tB\nC\tD' }], paras: [N, N, { ...N, section: { kind, page: two, hf, restart: 1, format: 'lowerRoman' } }] };
      const got = textToTable(t, 1, 2, { sep: 'tab', width: 400 }).t;
      const secs = sectionsOf(got);
      expect(secs).toHaveLength(2);
      expect(secs[1]).toMatchObject({ first: 2, kind: 'continuous', page: two, hf, restart: 1, format: 'lowerRoman' });
      expect(layouter().layout(got).pages).toHaveLength(1);
      expect(rt.plainText(got.runs)).toBe('Intro\n\uFFFC\n');
    }
  });
  it('a section on paper of another size is kept at the end too, on a page of its own', () => {
    const t: DocText = { ...d, runs: [{ ...n, text: 'Intro\nA\tB\nC\tD' }], paras: [N, N, { ...N, section: { kind: 'nextPage', page: wide, hf: zones('Appendix') } }] };
    const got = textToTable(t, 1, 2, { sep: 'tab', width: 400 }).t;
    expect(sectionsOf(got)[1]).toMatchObject({ page: wide, hf: { header: ['', 'Appendix', ''] } });
    expect(layouter().layout(got).pages.map((p) => [p.w, p.h])).toEqual([[d.page.w, d.page.h], [wide.w, wide.h]]);
  });
  it('later linked sections show the header and footer they did, on their first pages too', () => {
    const first = { header: ['First', '', ''] as [string, string, string], footer: ['', '', ''] as [string, string, string] };
    // the header's number (none, left off the first page, on it), its first page, and each section's own Different First Page
    for (const numbers of ['none', 'footer-center'] as const) for (const onFirst of [true, false]) for (const firstPage of [undefined, true]) for (const inside of [undefined, false, true]) for (const later of [undefined, false, true]) {
      const hf = { ...zones('Part'), numbers, onFirst, ...(firstPage ? { firstPage, first } : {}) };
      const link = (titlePg: boolean | undefined) => ({ kind: 'nextPage' as const, ...(titlePg === undefined ? {} : { titlePg }) });
      const t: DocText = {
        ...d, runs: [{ ...n, text: 'Intro\nA\tB\nC\tD\nE\tF\nAfter\nLater\nLast\nOwn\nEnd' }],
        paras: [N, N, { ...N, section: { kind: 'nextPage', hf } }, { ...N, section: link(inside) }, N, { ...N, section: link(later) }, { ...N, section: link(undefined) }, { ...N, section: { kind: 'nextPage', hf: zones('Own') } }, { ...N, section: link(true) }],
      };
      const seen = (x: DocText) => sectionsOf(x).slice(-5).map((s) => ({ ...s.hf, firstPage: !!s.hf.firstPage, first: s.hf.firstPage ? s.hf.first : undefined }));
      expect(seen(textToTable(t, 1, 3, { sep: 'tab', width: 400 }).t), JSON.stringify({ numbers, onFirst, firstPage, inside, later })).toEqual(seen(t));
    }
  });
  it('a later section linked to one in the table keeps its Different First Page', () => {
    const hf = { ...d.hf, numbers: 'none' as const, onFirst: false, header: ['', 'Part', ''] as [string, string, string], firstPage: true, first: { header: ['First', '', ''] as [string, string, string], footer: ['', '', ''] as [string, string, string] } };
    const t: DocText = {
      ...d, runs: [{ ...n, text: 'Intro\nA\tB\nC\tD\nE\tF\nAfter\nLater' }],
      paras: [N, N, { ...N, section: { kind: 'nextPage', hf } }, { ...N, section: { kind: 'nextPage', titlePg: false } }, N, { ...N, section: { kind: 'nextPage' } }],
    };
    const before = sectionsOf(t), after = sectionsOf(textToTable(t, 1, 3, { sep: 'tab', width: 400 }).t);
    expect([before[2].hf.firstPage, before[3].hf.firstPage]).toEqual([undefined, true]);
    expect([after[1].hf.firstPage, after[2].hf.firstPage]).toEqual([undefined, true]);
    expect(after[2].hf.first).toEqual(hf.first);
    expect(after[2].linked).toBe(true);
  });
});

describe('Zotero\'s bibliography HTML', () => {
  it('keeps underline and small capitals', () => {
    // the forms citeproc's HTML output has for CSL text-decoration="underline" and font-variant="small-caps"
    const [e] = bibFromHtml('<div class="csl-entry"><span style="font-variant:small-caps;">Smith, J.</span> A <span style="text-decoration:underline;">title <i>in</i> <span style="text-decoration:none;">two</span></span>.</div>');
    expect(e.pieces).toEqual([
      { text: 'Smith, J.', smallCaps: true }, { text: ' A ' }, { text: 'title ', underline: true }, { text: 'in', underline: true, italic: true },
      { text: ' ', underline: true }, { text: 'two.' },
    ]);
  });
  it('is laid out with them', () => {
    const t = {
      ...d, runs: [objectRun(1, n)], paras: [N], references: [],
      objects: { 1: { kind: 'bib', live: { for: '', entries: [{ label: '', pieces: [{ text: 'Smith', smallCaps: true }] }] } } },
    } as unknown as DocText;
    // (small capitals: the letters after the first are smaller capitals)
    const pieces = layouter().layout(t).text.lines.flatMap((l) => l.pieces).filter((g) => /[A-Z]/i.test(g.text));
    expect(pieces.map((g) => g.text)).toEqual(['S', 'MITH']);
    expect(pieces[1].size).toBeLessThan(pieces[0].size);
  });
  it('is saved with them to Word, OpenDocument and Rich Text, and read back with them', async () => {
    const t = {
      ...d, runs: [objectRun(1, n)], paras: [N], references: [],
      objects: { 1: { kind: 'bib', live: { for: '', entries: [{ label: '', pieces: [{ text: 'Smith', smallCaps: true }, { text: ' 2021' }] }] } } },
    } as unknown as DocText;
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const deps = { async picture() { return { png, w: 10, h: 10 }; }, async svgToPng() { return png; } } as never;
    expect(strFromU8(unzipSync(await writeDocx(t, deps))['word/document.xml'])).toMatch(/<w:smallCaps\/>(?:(?!<\/w:r>).)*Smith/);
    expect(strFromU8(unzipSync(await writeOdt(t, deps))['content.xml'])).toContain('small-caps');
    const rtf = await writeRtf(t, deps);
    expect(typeof rtf === 'string' ? rtf : strFromU8(rtf as Uint8Array)).toMatch(/\\scaps\b[^{}]*Smith/);
    // (OpenDocument and Rich Text files hold the bibliography as text)
    for (const back of [(await readOdt(await writeOdt(t, deps))).doc, (await readRtf(rtf)).doc]) {
      expect(back.runs.filter((r) => r.smallCaps).map((r) => r.text)).toEqual(['Smith']);
    }
  }, 60000);
  it('kept from a Word file with its small capitals, and saved back with them', async () => {
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const run = (s: string, look = '') => `<w:r><w:rPr>${look}</w:rPr><w:t xml:space="preserve">${s}</w:t></w:r>`;
    const char = (k: string) => `<w:r><w:fldChar w:fldCharType="${k}"/></w:r>`;
    const body = `<w:p>${run('Text')}</w:p><w:p>${char('begin')}<w:r><w:instrText xml:space="preserve"> ADDIN EN.REFLIST </w:instrText></w:r>${char('separate')}${run('1.\t')}${run('Smith', '<w:smallCaps/>')}${run(', J. 2021')}${char('end')}</w:p>`;
    const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument';
    const file = zipSync({
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
      '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}" Target="word/document.xml"/></Relationships>`),
      'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`),
    });
    const want = [{ text: 'Smith', smallCaps: true }, { text: ', J. 2021' }];
    const keep = { keepBibliography: () => true };
    const { doc } = await readDocx(new Uint8Array(file), keep);
    expect(bibliography(doc).map((e) => e.pieces)).toEqual([want]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const saved = await writeDocx(doc, { async picture() { return { png, w: 10, h: 10 }; }, async svgToPng() { return png; } });
    expect(bibliography((await readDocx(saved, keep)).doc).map((e) => e.pieces)).toEqual([want]);
  }, 60000);
});

describe('Edit Link: a place the list does not have', () => {
  const first = (link: string, places: object[] = [{ link: '#slide=1', label: '1. Results' }]) => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    document.body.replaceChildren();
    void askLink({ link, text: 'x', places, placeTitle: 'Place' } as never);
    const list = document.querySelector<HTMLSelectElement>('select.link-places')!;
    return [list.options[0].textContent, list.value];
  };
  it('is named in words, and still the one picked', () => {
    expect(first('#slide=7')).toEqual(['A deleted slide (where it links now)', '#slide=7']);
    expect(first('#key=3')).toEqual(['A view on a Canvas slide (where it links now)', '#key=3']);
    expect(first('#grid')).toEqual(['Slide picker (every slide, where it links now)', '#grid']);
    // (in a document it is a bookmark's name)
    expect(first('#grid', [{ link: '#_Ref1', label: 'Results' }])).toEqual(['grid (where it links now)', '#grid']);
    // (a document's or spreadsheet's list never has slides: not called deleted there)
    expect(first('#slide=7', [{ link: '#Sheet1', label: 'Sheet1' }])).toEqual(['A slide (where it links now)', '#slide=7']);
    expect(first('#slide=7', [])).toEqual(['A slide (where it links now)', '#slide=7']);
    expect(first('#foo)')).toEqual(['foo) (where it links now)', '#foo)']);
    expect(first('#_Ref123')).toEqual(['_Ref123 (where it links now)', '#_Ref123']);
  });
});

describe('a copy the system clipboard refuses', () => {
  it('is told by a spreadsheet chart\'s Copy as Picture and Copy as SVG', async () => {
    clip.refuse = 'the clipboard is being used by another program. Try again.';
    try {
      const flash = vi.fn();
      const charts = new SheetCharts({ view: {}, edit: () => undefined, flash } as never);
      const c = chartFromRange(new Workbook(['Data']).sheets[0], { r1: 0, c1: 0, r2: 2, c2: 1 }, 'column');
      Object.defineProperty(charts, 'chart', { get: () => c });
      Object.assign(charts, { dataOf: () => [], pictureOf: () => ({ items: [], canvas: document.createElement('canvas') }) });
      await charts.copyPicture();
      await charts.copySvg();
      const said = 'Could not copy: the clipboard is being used by another program. Try again.';
      expect(flash.mock.calls).toEqual([[said], [said]]);
    } finally { clip.refuse = ''; }
  });
  // (main.ts, the app's start, can't be loaded in a test, nor the Windows-only Rust: read as text)
  it('is told in one wording wherever an SVG or a picture made of shapes is copied', () => {
    for (const f of ['main.ts', 'ui/sheet-chart-ui.ts', 'ui/si-xray.ts']) {
      const src = readFileSync(join(__dirname, '../src', f), 'utf8');
      const calls = src.split('\n').filter((l) => /(?:await|return) copy(?:Svg|PictureItems)\(/.test(l));
      expect(calls.length, f).toBeGreaterThan(1);
      for (const l of calls) expect(l, f).toContain('Could not copy: ');
    }
  });
  it('reads on after "Could not copy: " in the Windows app\'s own messages', () => {
    const rs = readFileSync(join(__dirname, '../src-tauri/src/clipboard.rs'), 'utf8');
    const said = [...rs.matchAll(/Err\("([^"]+)"/g)].map((m) => m[1]);
    expect(said.length).toBeGreaterThan(4);
    expect(said.filter((m) => /^[A-Z][a-z]/.test(m))).toEqual([]);
  });
});
