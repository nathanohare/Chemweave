// @vitest-environment jsdom
//
// Document mode: endnotes and the empty line in Outline, Convert
// Text to Table at the end of a document, Zotero's underline and small capitals, and Edit Link's list.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { DocLayouter } from '../src/document/doc-layout';
import { newDocument, noteStyle, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { hiddenParas, newOutline } from '../src/document/doc-views';
import { sectionsOf } from '../src/document/sections';
import { textToTable } from '../src/document/table-convert';
import { bibFromHtml } from '../src/document/zotero-live';
import { askLink } from '../src/ui/links-ui';
import * as rt from '../src/richtext';
import type { ParaStyle } from '../src/model';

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

describe('Convert Text to Table: sections', () => {
  const wide = { ...d.page, w: 842, h: 595 };
  it('a break inside text at the end of the document leaves no page of its own after the table', () => {
    const t: DocText = { ...d, runs: [{ ...n, text: 'Intro\nA\tB\nC\tD' }], paras: [N, N, { ...N, section: { kind: 'nextPage', page: wide } }] };
    const got = textToTable(t, 1, 2, { sep: 'tab', width: 400 }).t;
    expect(sectionsOf(got)).toHaveLength(1);
    expect(layouter().layout(got).pages).toHaveLength(1);
    expect(rt.plainText(got.runs)).toBe('Intro\n\uFFFC\n');
  });
  it('a later section linked to one in the table keeps its Different First Page', () => {
    const hf = { ...d.hf, header: ['', 'Part', ''] as [string, string, string], firstPage: true, first: { header: ['First', '', ''] as [string, string, string], footer: ['', '', ''] as [string, string, string] } };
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
  it('is saved with them to Word, OpenDocument and Rich Text', async () => {
    const { writeDocx } = await import('../src/io/docx-write');
    const { writeOdt } = await import('../src/io/odt');
    const { writeRtf } = await import('../src/io/rtf');
    const t = {
      ...d, runs: [objectRun(1, n)], paras: [N], references: [],
      objects: { 1: { kind: 'bib', live: { for: '', entries: [{ label: '', pieces: [{ text: 'Smith', smallCaps: true }] }] } } },
    } as unknown as DocText;
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const deps = { async picture() { return { png, w: 10, h: 10 }; }, async svgToPng() { return png; } } as never;
    expect(strFromU8(unzipSync(await writeDocx(t, deps))['word/document.xml'])).toMatch(/<w:smallCaps\/>(?:(?!<\/w:r>).)*Smith/);
    expect(strFromU8(unzipSync(await writeOdt(t, deps))['content.xml'])).toContain('small-caps');
    const rtf = await writeRtf(t, deps);
    expect(typeof rtf === 'string' ? rtf : strFromU8(rtf as Uint8Array)).toMatch(/\\scaps\b[^{}]*Smith/);
  });
});

describe('Edit Link: a place the list does not have', () => {
  const first = (link: string) => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    document.body.replaceChildren();
    void askLink({ link, text: 'x', places: [{ link: '#slide=1', label: '1. Results' }], placeTitle: 'Slide in this deck' } as never);
    const list = document.querySelector<HTMLSelectElement>('select.link-places')!;
    return [list.options[0].textContent, list.value];
  };
  it('is named in words, and still the one picked', () => {
    expect(first('#slide=7')).toEqual(['A deleted slide (where it links now)', '#slide=7']);
    expect(first('#key=3')).toEqual(['A view on a Canvas slide (where it links now)', '#key=3']);
    expect(first('#grid')).toEqual(['Slide picker (every slide) (where it links now)', '#grid']);
    expect(first('#_Ref123')).toEqual(['_Ref123 (where it links now)', '#_Ref123']);
  });
});

describe('a copy the system clipboard refuses', () => {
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
