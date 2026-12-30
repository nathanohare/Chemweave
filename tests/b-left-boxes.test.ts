// @vitest-environment jsdom
//
// Small leftovers: a loose chiral flag, "et al." taken apart, HOESY titles, an author called Hospital, a contents line over a text
// box, PowerPoint's limits of spacing, raised cross-references in Word files, and a bookmark in a table of an .rtf footnote.
// no source needed: no chemistry values

import './doc-mode-harness';
import { strFromU8, strToU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { structureMover } from '../src/chem/move-structure';
import { Deck } from '../src/deck/deck';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import type { DocFile } from '../src/document/doc-file';
import { refFromCsl } from '../src/document/live-cites';
import { fromCrossref, parseReferenceText } from '../src/document/references';
import type { Vec } from '../src/geom';
import { readDocx } from '../src/io/docx-read';
import { writeDocx } from '../src/io/docx-write';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readRtf } from '../src/io/rtf';
import { fromZotero } from '../src/library/online';
import { Doc } from '../src/model';
import { newPara, R } from '../src/si/si-import-read';
import { typeFromText } from '../src/si/si-import-spectra';
import { readCover } from '../src/si/si-import-text';
import { SiPreview } from '../src/ui/si-preview';

it('a chiral flag stuck to no atom goes with its structure when that is laid out again', () => {
  const doc = new Doc();
  doc.edit('Draw', () => {
    for (const x of [0, 200]) {
      const two = [doc.addAtom(x, 0, 6).id, doc.addAtom(x + 14, 0, 6).id];
      doc.addBond(two[0], two[1], 1);
      addChiralFlag(doc, two, 'Absolute');
    }
  });
  // (an edit would stick them to the atoms near them)
  doc.bulk(() => { for (const s of [...doc.shapes.values()]) doc.updateShape(s.id, { pin: undefined }); });
  const flags = [...doc.shapes.values()], [a, b] = [...doc.atoms.keys()];
  expect(flags.map((s) => s.pin)).toEqual([undefined, undefined]);
  doc.bulk(() => structureMover(doc)([a, b], { x: 0, y: 50 }));
  expect(flags.map((s) => doc.shapes.get(s.id)!.y1)).toEqual([flags[0].y1 + 50, flags[1].y1]);
});

it('"et al." is the authors left out when another program keeps it as a person\'s two names', () => {
  const roe = ['Roe, Jane', 'et al.'];
  expect(refFromCsl({ type: 'article-journal', author: [{ family: 'Roe', given: 'Jane' }, { family: 'al.', given: 'et' }] }).authors).toEqual(roe);
  expect(fromCrossref({ type: 'journal-article', author: [{ family: 'Roe', given: 'Jane' }, { family: 'others', given: 'and' }] }).authors).toEqual(roe);
  expect(fromZotero({ data: { itemType: 'journalArticle', creators: [{ creatorType: 'author', lastName: 'Roe', firstName: 'Jane' }, { creatorType: 'author', lastName: 'al', firstName: 'et' }] } }, new Map()).authors).toEqual(roe);
  expect(parseReferenceText('TY  - JOUR\nAU  - Roe, Jane\nAU  - al., et\nTI  - An Example\nER  - ')[0].authors).toEqual(roe);
  // (names that only look so)
  expect(refFromCsl({ type: 'article-journal', author: [{ family: 'Al', given: 'Etta' }, { family: 'Others' }] }).authors).toEqual(['Al, Etta', 'Others']);
});

it('a HOESY title names a 2-D spectrum, and "1D HOESY" a spectrum of its nucleus', () => {
  expect(['1H-19F HOESY', '1D 1H-19F HOESY', '19F 1D HOESY'].map(typeFromText)).toEqual(['2D NMR', '1H', '19F']);
});

it('an author called Hospital is no affiliation', () => {
  const p = (text: string, bold = false) => newPara([R(text, bold)], { size: bold ? 14 : 10 });
  const cover = (...lines: string[]) => { const c = readCover([p('Synthesis of an Example', true), p('Jane Roe,* John Doe,'), ...lines.map((l) => p(l))], new Map()); return [c.authors.map((a) => a.name), c.affiliations.map((a) => a.text)]; };
  expect(cover('A. Hospital and J. Sample', 'Example General Hospital, Example City')).toEqual([['Jane Roe', 'John Doe', 'A. Hospital', 'J. Sample'], ['Example General Hospital, Example City']]);
});

it('a line of a contents over a text box behind the text gives its own link in the Live Preview', () => {
  const host = document.createElement('div');
  document.body.append(host);
  const pv = new SiPreview(host, { flash: () => {}, labelOf: () => 'Text', read: async () => '', write: async () => {}, refresh: () => {}, hoverSource: () => {}, pick: () => {} } as never);
  const doc = {
    ...newDocument(), runs: [objectRun(1, {}), objectRun(2, {}), { text: '\nFirst Heading\nText' }], paras: [{}, { style: 'Heading1' }, {}],
    objects: { 1: { kind: 'textbox', runs: [{ text: 'box link '.repeat(40), link: 'https://example.org/box' }], w: 400, float: { wrap: 'behind', x: 0, y: -3.6 } }, 2: { kind: 'toc', levels: 3 } },
  } as unknown as DocText;
  pv.show({ compiled: { doc, sources: [], blocks: [], notes: [], custom: [] }, key: 'whole', owner: {}, editable: true } as never);
  const priv = pv as never as { file: DocFile; view: { toDoc(x: number, y: number): Vec }; linkAtPointer(e: MouseEvent): string | null };
  const line = priv.file.layout().text.lines.find((l) => l.pieces.some((g) => g.link))!, g = line.pieces.find((x) => x.link)!;
  priv.view.toDoc = () => ({ x: g.x + g.w / 2, y: line.y - 3 });
  expect(priv.linkAtPointer(new MouseEvent('click'))).toBe(g.link);
});

it('no spacing in a PowerPoint file is more than PowerPoint takes', async () => {
  const doc = new Doc();
  doc.edit('Text', () => { doc.addCaption({ x: 20, y: 20, runs: [{ text: 'Text', spacing: 1e6 }], justify: 'left', paras: [{ linePt: 1e5, spaceBefore: 1e5, spaceAfter: 1e5 }] } as never); doc.addCaption({ x: 20, y: 90, runs: [{ text: 'Text' }], justify: 'left', lineSpacing: 500 } as never); });
  const deck = Deck.blank(new Doc()), PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
  const files = unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc, notes: '' }] } as unknown as DeckData, opts));
  const slide = strFromU8(files['ppt/slides/slide1.xml']), most = (re: RegExp) => Math.max(...[...slide.matchAll(re)].map((m) => Number(m[1])));
  // (ECMA-376 part 1, 20.1.10.74, 20.1.10.77 and 20.1.10.78)
  expect([most(/ spc="(-?\d+)"/g), most(/<a:spcPts val="(\d+)"/g), most(/<a:spcPct val="(\d+)"/g)]).toEqual([400000, 158400, 13200000]);
});

describe('a cross-reference, a caption number and a page reference raised in Word', () => {
  it('stay raised', async () => {
    const t = {
      ...newDocument(), runs: [{ text: 'Figure ' }, { ...objectRun(1), sup: true }, { text: '\nSee ' }, { ...objectRun(2), sup: true }, { text: ' on ' }, { ...objectRun(3), sub: true }], paras: [{ marks: ['Here'] }, {}],
      objects: { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'ref', target: 1 }, 3: { kind: 'field', code: 'pageref', target: 'Here' } },
    } as unknown as DocText;
    const { doc } = await readDocx(await writeDocx(t, {} as never));
    const look = doc.runs.filter((r) => r.obj !== undefined).map((r) => [doc.objects[r.obj!].kind, r.sup ? 'sup' : r.sub ? 'sub' : '']);
    expect(look).toEqual([['seq', 'sup'], ['ref', 'sup'], ['field', 'sub']]);
  });
});

it('a bookmark in the last cell of a table in an .rtf footnote stays in that cell\'s row', () => {
  const { doc } = readRtf(strToU8(String.raw`{\rtf1\ansi Text{\super\chftn}{\footnote\pard\plain{\super\chftn}\trowd\cellx2000\cellx4000\pard\intbl One\cell Two{\*\bkmkstart Here}{\*\bkmkend Here}\cell\row\pard After}\par}`));
  const note = Object.values(doc.objects).find((o) => o.kind === 'note') as { runs: { text: string }[]; paras: { marks?: string[] }[] };
  const lines = note.runs.map((r) => r.text).join('').split('\n');
  expect(lines[note.paras.findIndex((p) => p.marks?.includes('Here'))]).toContain('Two');
});
