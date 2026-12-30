// @vitest-environment jsdom
//
// Small leftovers: a loose chiral flag, "et al." taken apart, HOESY titles, an author called Hospital, a contents line over a text
// box, PowerPoint's limits of spacing, raised cross-references in Word files, and a bookmark in a table of an .rtf footnote.
// no source needed: no chemistry values

import './doc-mode-harness';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { structureMover } from '../src/chem/move-structure';
import { Deck } from '../src/deck/deck';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import type { DocFile } from '../src/document/doc-file';
import { cslFromRef, refFromCsl } from '../src/document/live-cites';
import { cleanRef, fromCrossref, parseReferenceText, type Reference } from '../src/document/references';
import { Editor } from '../src/editor/editor';
import type { Vec } from '../src/geom';
import { readDocx } from '../src/io/docx-read';
import { writeDocx } from '../src/io/docx-write';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readRtf } from '../src/io/rtf';
import { fromZotero } from '../src/library/online';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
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
  // (and Clean Up Structure, which gives each atom a place of its own, takes it as far as the atom nearest it)
  const host = document.createElement('div');
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(document.createElement('canvas'), document.createElement('canvas')), host), at = doc.shapes.get(flags[0].id)!;
  const pos = new Map([a, b].map((id) => [id, { x: doc.atoms.get(id)!.x + 30, y: doc.atoms.get(id)!.y + 7 }]));
  expect(ed.applyCleanUp([{ label: '', pos, displays: new Map() } as never])).toBe(true);
  const now = doc.shapes.get(flags[0].id)!;
  expect([now.x1 - at.x1, now.y1 - at.y1].map(Math.round)).toEqual([30, 7]);
  doc.undo();
  expect(doc.shapes.get(flags[0].id)!.x1).toBe(at.x1);
});

it('a loose chiral flag that goes with its structure stays its own beside another molecule', () => {
  const make = () => {
    const doc = new Doc(), two = (x: number, y: number) => { const t = [doc.addAtom(x, y, 6).id, doc.addAtom(x + 14, y, 6).id]; doc.addBond(t[0], t[1], 1); return t; };
    const [a, b] = doc.edit('Draw', () => { const t = two(0, 0); addChiralFlag(doc, t, 'Absolute'); return [t, two(0, 100)]; });
    doc.bulk(() => { for (const s of [...doc.shapes.values()]) doc.updateShape(s.id, { pin: undefined }); });
    const flag = [...doc.shapes.values()][0].id, s = doc.shapes.get(flag)!, by = 100 - (s.y1 + s.y2) / 2 - 2;
    return { doc, a, b, flag, by, owner: () => a.includes(doc.shapes.get(flag)!.pin?.ref[0] ?? -1), nearer: () => { const f = doc.shapes.get(flag)!, y = (f.y1 + f.y2) / 2; return Math.abs(y - 100) < Math.abs(y - doc.atoms.get(a[0])!.y); } };
  };
  const one = make(), host = document.createElement('div');
  document.body.append(host);
  const ed = new Editor(one.doc, new Renderer(document.createElement('canvas'), document.createElement('canvas')), host);
  ed.applyCleanUp([{ label: '', pos: new Map(one.a.map((id) => [id, { x: one.doc.atoms.get(id)!.x, y: one.by }])), displays: new Map() } as never]);
  expect([one.nearer(), one.owner()]).toEqual([true, true]);
  const other = make();
  // (the editor's own repair after each change, which sticks a loose flag to what is nearest)
  other.doc.edit('Move', () => structureMover(other.doc)(other.a, { x: 0, y: other.by }));
  expect([other.nearer(), other.owner()]).toEqual([true, true]);
});

it('"et al." is the authors left out when another program keeps it as a person\'s two names', () => {
  const roe = ['Roe, Jane', 'et al.'];
  expect(refFromCsl({ type: 'article-journal', author: [{ family: 'Roe', given: 'Jane' }, { family: 'al.', given: 'et' }] }).authors).toEqual(roe);
  expect(fromCrossref({ type: 'journal-article', author: [{ family: 'Roe', given: 'Jane' }, { family: 'others', given: 'and' }] }).authors).toEqual(roe);
  expect(fromZotero({ data: { itemType: 'journalArticle', creators: [{ creatorType: 'author', lastName: 'Roe', firstName: 'Jane' }, { creatorType: 'author', lastName: 'al', firstName: 'et' }] } }, new Map()).authors).toEqual(roe);
  expect(parseReferenceText('TY  - JOUR\nAU  - Roe, Jane\nAU  - al., et\nTI  - An Example\nER  - ')[0].authors).toEqual(roe);
  expect(parseReferenceText('@article{a, author = {Roe, Jane and al., et}, title = {An Example}}')[0].authors).toEqual(roe);
  // (an author changed here leaves the manager's own entry for the others)
  const rest = { family: 'others', given: 'and' }, item = { type: 'article-journal', author: [{ family: 'Roe', given: 'Jane' }, rest] };
  const ref = { ...refFromCsl(item), live: { app: 'zotero', id: '1', item } } as Reference;
  expect(cslFromRef({ ...ref, authors: ['Doe, John', 'et al.'] }).author).toEqual([{ family: 'Doe', given: 'John' }, rest]);
  // (a file saved when it was not read so has what is the manager's own)
  expect(cslFromRef(cleanRef({ ...ref, authors: ['Roe, Jane', 'others, and'] })).author).toEqual(item.author);
  expect(refFromCsl({ type: 'article-journal', author: [{ family: 'Roe', given: 'Jane,' }] }).authors).toEqual(['Roe, Jane']);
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
  expect(cover('J.-P. Hospital and J. Sample')[1]).toEqual([]);
  for (const place of ['King George V Hospital', 'Sector B Hospital', 'Example-Hospital', '†Hospital of Example', 'St. Example Hospital']) expect(cover(place)[1]).toHaveLength(1);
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
  // (its menu opens and copies the link, and offers no change of a link that no text here has)
  (pv as never as { textMenu(e: MouseEvent): void }).textMenu(new MouseEvent('contextmenu'));
  const menu = document.body.textContent!;
  expect(menu).toContain('Copy Link');
  expect(menu).not.toMatch(/Edit Link|Remove Link/);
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
    // (and where Word has raised only the number that it shows)
    const files = unzipSync(await writeDocx({ ...t, runs: t.runs.map((r) => ({ ...r, sup: undefined, sub: undefined })) } as DocText, {} as never));
    const xml = strFromU8(files['word/document.xml']), up = '<w:vertAlign w:val="superscript"/>';
    const raised = xml.replace(/(fldCharType="separate"\/><\/w:r>)<w:r>(?:<w:rPr>([^]*?)<\/w:rPr>)?/g, (_m, sep: string, props?: string) => `${sep}<w:r><w:rPr>${props ?? ''}${up}</w:rPr>`).replace(/<w:r>(?:<w:rPr>([^]*?)<\/w:rPr>)?(<w:fldChar w:fldCharType="separate"\/>)/g, (_m, props: string | undefined, sep: string) => `<w:r><w:rPr>${props ?? ''}${up}</w:rPr>${sep}`);
    expect(raised).not.toBe(xml);
    files['word/document.xml'] = strToU8(raised);
    const got = (await readDocx(zipSync(files))).doc;
    expect(got.runs.filter((r) => ['seq', 'ref'].includes(got.objects[r.obj!]?.kind)).map((r) => !!r.sup)).toEqual([true, true]);
  });
});

it('a bookmark in the last cell of a table in an .rtf footnote stays in that cell\'s row', () => {
  const { doc } = readRtf(strToU8(String.raw`{\rtf1\ansi Text{\super\chftn}{\footnote\pard\plain{\super\chftn}\trowd\cellx2000\cellx4000\pard\intbl One\cell Two{\*\bkmkstart Here}{\*\bkmkend Here}\cell\row\pard After}\par}`));
  const note = Object.values(doc.objects).find((o) => o.kind === 'note') as { runs: { text: string }[]; paras: { marks?: string[] }[] };
  const lines = note.runs.map((r) => r.text).join('').split('\n');
  expect(lines[note.paras.findIndex((p) => p.marks?.includes('Here'))]).toContain('Two');
});
