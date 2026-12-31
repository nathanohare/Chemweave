// Small, good files for the growth check (tests/growth.ts), built round texts written here, and what
// opening and showing one takes. Each file holds one or two of everything a reader has a loop for, so
// that the harness can repeat each part of it. Nothing here was made by another program; the only
// chemistry is textbook chemistry (aspirin). Add a part here when a reader learns a new one: the harness then repeats it.
import { strToU8, zipSync } from 'fflate';
import { readDocx } from '../src/io/docx-read';
import { readOdt } from '../src/io/odt';
import { readOds } from '../src/io/ods';
import { readRtf } from '../src/io/rtf';
import { readPptx } from '../src/io/pptx-read';
import { readXlsx } from '../src/io/xlsx';
import { readCdxml } from '../src/io/cdxml';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { readCml } from '../src/io/cml';
import { checkedOwn } from '../src/document/own-clip';
import { readDocx as readSource } from '../src/si/ms-read';
import { readSiDocx } from '../src/si/si-import-read';
import type { Workbook } from '../src/sheet/workbook';
import { colOf, rowOf } from '../src/sheet/refs';
import { htmlToRich } from '../src/text/html';
import { layoutText } from '../src/text/layout';
import { DocLayouter } from '../src/document/doc-layout';
import type { DocText } from '../src/document/document';
import { structureDoc } from '../src/sheet/structure-doc';
import { recordPicture } from '../src/render/picture';
import { ACS_1996 } from '../src/style';
import { labelGraph } from '../src/chem/labels';
import { atomWarnings } from '../src/chem/warnings';
import type { Doc } from '../src/model';

/** The texts in a file by path (a text file has one, named ''). */
export type Parts = Record<string, string>;

// (a combining mark has no width of its own)
const measure = (t: string) => (/\p{M}/u.test(t) ? t.replace(/\p{M}/gu, '') : t).length * 5;
const layDoc = (doc: DocText) => { new DocLayouter({ measure, drawingSize: () => ({ w: 40, h: 30 }) }).layout(doc); };
/** What the Canvas does on a drawing it opened: draws it and checks each atom. */
const showDrawing = (doc: Doc) => { recordPicture(doc, 0, undefined, measure); for (const a of doc.atoms.values()) atomWarnings(doc, a); };
/** Works every formula out and gives each cell's text, as the grid does. */
const showBook = (book: Workbook) => { book.recalc(); for (const s of book.sheets) for (const at of s.cells.keys()) s.shownText(rowOf(at), colOf(at)) };
// (stored, not compressed: the time to unpack isn't the reader's)
// (a Word file inside another is given as its text, and is compressed: many of them that unpack to much are a small file)
const inner = (body: string) => zipSync({
  '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
  '_rels/.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
  'word/document.xml': strToU8(body),
});
const zip = (p: Parts) => zipSync(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, k.endsWith('.docx') ? inner(v) : strToU8(v)])), { level: 0 });
/** What the app gives the Word reader: each font it is handed is kept (as a copy, src/fonts.ts), and a Chem4Word structure is read. */
const readWord = async (b: Uint8Array) => { const fonts: Uint8Array[] = []; const { doc } = await readDocx(b, { embeddedFont: (_name, faces) => { for (const f of faces) fonts.push(f.data.slice()); }, cml: (text) => readCml(text) }); return { doc, fonts }; };

/** Makes the file, untimed, and gives the steps, each timed by itself: opening it, then showing what opening gave. */
export const OPEN: Record<string, (p: Parts) => [open: () => unknown, show?: (got: never) => unknown]> = {
  docx: (p) => { const b = zip(p); return [() => readWord(b), ({ doc }: { doc: DocText }) => layDoc(doc)]; },
  odt: (p) => { const b = zip(p); return [() => readOdt(b).doc, layDoc]; },
  rtf: (p) => { const b = strToU8(p['']); return [() => readRtf(b).doc, layDoc]; },
  pptx: (p) => { const b = zip(p); return [() => readPptx(b).slides, (slides: ReturnType<typeof readPptx>['slides']) => { for (const s of slides) recordPicture(structureDoc(s.contents, { ...ACS_1996 }), 0, undefined, measure); }]; },
  xlsx: (p) => { const b = zip(p); return [async () => (await readXlsx(b)).book, showBook]; },
  ods: (p) => { const b = zip(p); return [() => readOds(b).book, showBook]; },
  /** A Word file read for a Supporting Information project (its second step reads it again, as a source to check against). */
  si: (p) => { const b = zip(p), said = (r: { error?: string | null }) => { if (r.error) throw new Error(r.error); return r; }; return [() => said(readSiDocx('example.docx', b)), () => said(readSource('example.docx', b))]; },
  html: (p) => [() => htmlToRich(p[''], { keepFonts: true }), (got: ReturnType<typeof htmlToRich>) => { if (got) layoutText({ runs: got.runs, paras: got.paras, justify: 'left', wrap: 300 } as never, 12, measure); }],
  /** A document's own copy, pasted: checked as JSON, then as it is in the clipboard's HTML. */
  'own copy': (p) => { const html = `<div data-chem-illustrator-text="${p[''].replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">Aspirin</div>`; return [() => checkedOwn(JSON.parse(p[''])), () => htmlToRich(html, { keepFonts: true })]; },
  /** A drawing's binary form, made (untimed) from its text and turned back into it, which the next kind opens. */
  cdx: (p) => { const b = cdxmlToCdx(p['']); return [() => cdxToCdxml(b)]; },
  cdxml: (p) => [() => readCdxml(p['']).doc, showDrawing],
  /** One atom's label in a drawing, opened, drawn, checked and read as a structure (as Expand Label and the file writers do). */
  label: (p) => { const cdxml = `<CDXML><page id="1"><fragment id="2"><n id="3" p="100 100"/><n id="4" p="114 108" NodeType="Unspecified"><t p="111 112"><s font="3" size="10">${p['']}</s></t></n><b id="5" B="3" E="4"/></fragment></page></CDXML>`; return [() => readCdxml(cdxml).doc, (doc: Doc) => { showDrawing(doc); labelGraph(p[''], 1); }]; },
  /** A justified, a centered and a left paragraph of a text, laid out. */
  text: (p) => [() => { for (const align of ['justify', 'center', 'left'] as const) layoutText({ runs: [{ text: p[''], font: 'Arial', size: 10 }], paras: [{ align } as never], justify: align, wrap: 103 } as never, 10, measure); }],
  /** Nothing the app opens, to try the check on (tests/growth.test.ts): work in step with the copies, or with their square; much kept of each; and one that is refused. */
  'made up': (p) => {
    const n = p[''].split('<b/>').length, is = (what: string) => p[''].startsWith(`<a ${what}`), steps = is('in-step') ? n * 60_000 : is('out-of-step') ? n * n * 40 : 0;
    return [() => {
      if (is('refused') && n > 100) throw new Error('too much');
      if (is('kept')) return Array.from({ length: n }, () => new Array(50_000).fill(n));
      let x = 0;
      for (let i = 0; i < steps; i++) x = (x * 31 + i) | 0;
      return x;
    }];
  },
};
