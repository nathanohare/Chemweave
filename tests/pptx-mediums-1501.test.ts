// @vitest-environment jsdom
//
// PowerPoint files, coordinators issues #1501, #1508 and #1553: animations of single paragraphs and
// By 1st Level Paragraphs, the Content with Caption layout in Slide Master view and Change Slide
// Size, the id of Medium Style 2 - Accent 2, a show without narration, and what is kept of a slide
// that can't be read whole. The decks are saved here in code, with the XML PowerPoint writes put in.

import { describe, it, expect, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Caption, type TableData } from '../src/model';
import { Deck, defaultMaster, STANDARD, WIDE, type LayoutDef, type Master } from '../src/deck/deck';
import { buildSteps, expandParas, followParas, readTiming, newAnim, partName, partOf, slideParts, wholeOfParas, type Anim } from '../src/deck/animation';
import { captionGroups, captionParas } from '../src/deck/playback';
import { AnimationUI } from '../src/ui/animation-ui';
import { writePptx, type PptxOptions, type DeckData } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { PPT_STYLE_IDS } from '../src/deck/table-styles';

// (a fault in the reader, made here where it compares a slide's background: no file is known to cause one after a slide's animations are read)
const fault = { on: false, picture: false, tree: false };
vi.mock('../src/deck/background', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/deck/background')>();
  return { ...real, sameBackground: (...a: Parameters<typeof real.sameBackground>) => { if (fault.on) throw new TypeError('a fault in the reader'); return real.sameBackground(...a); } };
});
// (and one in the last thing read of a slide, the prints of its structures' pictures)
vi.mock('../src/io/ole-kept', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/io/ole-kept')>();
  return { ...real, picturePrint: (...a: Parameters<typeof real.picturePrint>) => { if (fault.picture) throw new TypeError('a fault in the reader'); return real.picturePrint(...a); } };
});
// (and one in the first text read of a slide)
vi.mock('../src/io/native-print', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/io/native-print')>();
  return { ...real, textPrint: (...a: Parameters<typeof real.textPrint>) => { if (fault.tree) throw new TypeError('a fault in the reader'); return real.textPrint(...a); } };
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
type SlideData = DeckData['slides'][number];

const save = (slides: SlideData[], more: Partial<DeckData> = {}) => writePptx({ size: { ...WIDE }, master: defaultMaster(), slides, ...more }, opts);
const slideXml = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']);
function edited(bytes: Uint8Array, path: string, change: (xml: string) => string): Uint8Array {
  const files = unzipSync(bytes);
  const was = strFromU8(files[path]), now = change(was);
  expect(now).not.toBe(was);
  files[path] = strToU8(now);
  return zipSync(files);
}
const words = (c: Caption | undefined) => c?.runs.map((r) => r.text).join('');

// ---------------------------------------------------------------- animations

type Eff = { st: number; end?: number; node: 'click' | 'with' | 'after'; delay?: number; preset?: number; cls?: 'entr' | 'exit' };
/** One paragraph's effect as PowerPoint writes it. */
const effect = (spid: string, e: Eff) =>
  `<p:par><p:cTn id="9" presetID="${e.preset ?? 10}" presetClass="${e.cls ?? 'entr'}" presetSubtype="0" fill="hold" nodeType="${e.node}Effect"><p:stCondLst><p:cond delay="${e.delay ?? 0}"/></p:stCondLst><p:childTnLst>` +
  `<p:animEffect transition="${e.cls === 'exit' ? 'out' : 'in'}" filter="fade"><p:cBhvr><p:cTn id="9" dur="500"/><p:tgtEl><p:spTgt spid="${spid}"><p:txEl><p:pRg st="${e.st}" end="${e.end ?? e.st}"/></p:txEl></p:spTgt></p:tgtEl></p:cBhvr></p:animEffect>` +
  `</p:childTnLst></p:cTn></p:par>`;
/** A slide's timing: a click for each list of effects. */
const timing = (spid: string, clicks: Eff[][], build = ' build="p"') =>
  `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>` +
  clicks.map((list) => `<p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>` +
    `${list.map((e) => effect(spid, e)).join('')}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`).join('') +
  `</p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst><p:bldLst><p:bldP spid="${spid}" grpId="0"${build}/></p:bldLst></p:timing>`;

const textDoc = (text: string, more: Partial<Caption> = {}) => {
  const doc = new Doc();
  doc.bulk(() => { doc.addCaption({ x: 100, y: 100, runs: [{ text }], justify: 'left', ...more }); });
  return doc;
};
/** A slide of one text box with this timing in place of ours, read. */
async function readTimed(doc: Doc, clicks: Eff[][], build?: string) {
  const id = [...doc.captions.keys()][0];
  const bytes = await save([{ id: 1, layout: 'blank', doc, notes: '', anims: [newAnim({ kind: 'caption', id }, 'fade')] }]);
  const spid = /<p:bldP spid="(\d+)"/.exec(slideXml(bytes))![1];
  return again(edited(bytes, 'ppt/slides/slide1.xml', (x) => x.replace(/<p:timing>.*<\/p:timing>/s, timing(spid, clicks, build))));
}
function again(bytes: Uint8Array) {
  const got = readPptx(bytes);
  const doc = new Doc();
  doc.restoreContents(got.slides[0].contents);
  return { got, doc, anims: got.slides[0].anims ?? [], resave: () => save([{ ...got.slides[0], id: 1, doc } as SlideData]) };
}
const summary = (anims: Anim[]) => anims.map((a) => [a.target.para, a.start, a.byPara ?? false]);
/** The paragraphs each click brings in, as the show plays them. */
const played = (doc: Doc, anims: Anim[]) => buildSteps(expandParas(anims, (id) => captionParas(doc, id))).map((s) => s.items.map((i) => i.anim.target.para));

describe('PowerPoint animations ▸ one paragraph', () => {
  it('animates only the bullet the file animates, and saves it so', async () => {
    const r = await readTimed(textDoc('One\nTwo\nThree'), [[{ st: 2, node: 'click' }]]);
    expect(summary(r.anims)).toEqual([[2, 'click', false]]);
    expect(played(r.doc, r.anims)).toEqual([[2]]);
    expect(r.got.warnings).toEqual([]);
    const bytes = await r.resave();
    // (only some of its paragraphs animated: not a text box built by paragraph)
    expect(slideXml(bytes)).not.toContain('<p:bldP');
    expect([...slideXml(bytes).matchAll(/<p:pRg st="(\d+)" end="(\d+)"/g)].every((m) => m[1] === '2' && m[2] === '2')).toBe(true);
    expect(again(bytes).anims).toEqual(r.anims);
  });

  it('keeps an animation of every paragraph but a blank one as By Paragraph', async () => {
    const r = await readTimed(textDoc('One\n\nThree'), [[{ st: 0, node: 'click' }], [{ st: 2, node: 'click' }]]);
    expect(summary(r.anims)).toEqual([[undefined, 'click', true]]);
  });

  it('keeps PowerPoint\'s Reverse Order, last paragraph first', async () => {
    const r = await readTimed(textDoc('One\nTwo\nThree'), [2, 1, 0].map((st) => [{ st, node: 'click' }]));
    expect(played(r.doc, r.anims)).toEqual([[2], [1], [0]]);
    // (one animation of the whole text box, as PowerPoint shows it)
    expect(r.anims).toHaveLength(1);
    expect(r.anims[0]).toMatchObject({ byPara: true, lastFirst: true });
    const back = again(await r.resave());
    expect(back.anims).toEqual(r.anims);
    expect(played(back.doc, back.anims)).toEqual([[2], [1], [0]]);
  });

  it('reads many effects on every paragraph of a long text without failing, looking the text up once', () => {
    const lines = Array.from({ length: 2000 }, (_, k) => ({ at: [k], text: true }));
    const xml = `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">${timing('5', [Array.from({ length: 100 }, () => ({ st: 0, end: 1999, node: 'click' as const }))])}</p:sld>`;
    let asked = 0;
    const got = readTiming(new DOMParser().parseFromString(xml, 'application/xml').documentElement, () => ({ kind: 'caption', id: 1 }), () => undefined, () => { asked++; return lines; });
    expect(got.length).toBeGreaterThan(0);
    expect(got.length).toBeLessThan(50_000);
    expect(asked).toBe(1);
  });

  it('keeps to the same limit when the paragraphs have many line breaks', async () => {
    const one = [{ at: Array.from({ length: 1000 }, (_, k) => k), text: true }, { at: [1000], text: true }];
    const all = Array.from({ length: 1001 }, () => 'x');
    for (const ends of [[0], [0, 1]]) {
      const xml = `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">${timing('5', Array.from({ length: 300 }, () => ends.map((st) => ({ st, node: 'click' as const }))))}</p:sld>`;
      const said: string[] = [];
      const got = readTiming(new DOMParser().parseFromString(xml, 'application/xml').documentElement, () => ({ kind: 'caption', id: 1 }), (s) => said.push(s), () => one);
      expect(got.length).toBeGreaterThan(0);
      expect(expandParas(got, () => all).length).toBeLessThan(25_000);
      expect(said.join()).toMatch(/move the whole text box/);
    }
  });

  it('plays the lines of one paragraph together, in the order given or in reverse', () => {
    const doc = textDoc('One\nmore\nTwo', { paras: [{}, { soft: true }, {}] });
    const id = [...doc.captions.keys()][0];
    const clicks = (lastFirst?: boolean) => buildSteps(expandParas([{ ...newAnim({ kind: 'caption', id }, 'fade'), byPara: true, ...(lastFirst ? { lastFirst } : {}) }],
      (i) => captionParas(doc, i), undefined, (i) => captionGroups(doc, i))).map((s) => s.items.map((i) => i.anim.target.para));
    expect(clicks()).toEqual([[0, 1], [2]]);
    expect(clicks(true)).toEqual([[2], [0, 1]]);
  });

  it('counts a paragraph with a line break as one, all its lines moving together', async () => {
    const doc = textDoc('One\nmore\nTwo\nThree', { paras: [{}, { soft: true }, {}, {}] });
    const r = await readTimed(doc, [[{ st: 0, node: 'click' }], [{ st: 2, node: 'click' }]]);
    expect(played(r.doc, r.anims)).toEqual([[0, 1], [3]]);
    const back = again(await r.resave());
    expect(back.anims).toEqual(r.anims);
    // (each paragraph's effect written once)
    expect(slideXml(await back.resave()).match(/presetClass="entr"/g)).toHaveLength(2);
  });

  it('reads an effect on a run of paragraphs, one of paragraphs that are not there and damaged numbers', async () => {
    const ranged = await readTimed(textDoc('One\nTwo\nThree'), [[{ st: 1, end: 4000000000, node: 'click' }]]);
    expect(played(ranged.doc, ranged.anims)).toEqual([[1, 2]]);
    expect((await readTimed(textDoc('One\nTwo'), [[{ st: 7, node: 'click' }]])).anims).toEqual([]);
    expect((await readTimed(textDoc('One\nTwo'), [[{ st: NaN, node: 'click' }]])).anims).toHaveLength(1);
  });

  it('takes every paragraph at once, not built by paragraph, as the whole text box', async () => {
    const r = await readTimed(textDoc('One\nTwo'), [[{ st: 0, node: 'click' }, { st: 1, node: 'with' }]], '');
    expect(summary(r.anims)).toEqual([[undefined, 'click', false]]);
    expect(r.got.warnings).toEqual([]);
  });

  it('names the paragraph in the Animation Pane, and As One Object makes one animation of them', async () => {
    const r = await readTimed(textDoc('One\nTwo\nThree'), [[{ st: 0, node: 'click' }], [{ st: 2, node: 'click' }]]);
    expect(partName(r.doc, partOf(slideParts(r.doc), r.anims[1].target), 2)).toBe('Text box: Three');
    expect(summary(wholeOfParas(r.anims))).toEqual([[undefined, 'click', false]]);
    const shape: Anim = newAnim({ kind: 'shape', id: 99 }, 'fade');
    const change = (picked: number | null, cur: number[], byPara: true | undefined) => {
      let out: Anim[] = [];
      const fake = { picked, current: () => cur, anims: () => [shape, ...r.anims], setAnims: (a: Anim[]) => { out = a; } };
      (AnimationUI.prototype as unknown as { changePicked(c: Partial<Anim>, l: string): void }).changePicked.call(fake, { byPara }, 'Sequence');
      return summary(out);
    };
    expect(change(2, [2], undefined)).toEqual([[undefined, 'click', false], [undefined, 'click', false]]);
    expect(change(null, [1, 2], true)).toEqual([[undefined, 'click', false], [undefined, 'click', true]]);
  });
});

describe('an animation of one paragraph, when the text is edited here', () => {
  const only = (para: number): Anim => ({ ...newAnim({ kind: 'caption', id: 0 }, 'fade'), target: { kind: 'caption', id: 0, para } });
  /** A deck of one slide with this text, the paragraphs `paras` animated. */
  const deckOf = (text: string, paras: number[]) => {
    const d = new Deck(new Doc());
    const doc = textDoc(text), id = [...doc.captions.keys()][0];
    d.load([d.makeSlide('blank', doc.contents(), '', { anims: paras.map((p) => ({ ...only(p), target: { kind: 'caption', id, para: p } })) })], { ...WIDE }, defaultMaster());
    d.attach();
    return { d, type: (t: string) => d.host.edit('Typing', () => d.host.updateCaption(id, { runs: [{ text: t }] })), on: () => (d.slides[0].anims ?? []).map((a) => a.target.para) };
  };

  it('stays on its paragraph when others are added or deleted, and goes with its own', () => {
    const { d, type, on } = deckOf('One\nTwo\nThree', [2]);
    type('Two\nThree');
    expect(on()).toEqual([1]);
    type('Zero\nTwo\nThree, more');
    expect(on()).toEqual([2]);
    type('Zero\nTwo');
    expect(on()).toEqual([]);
    d.undo();
    expect(on()).toEqual([2]);
    d.undo();
    expect(on()).toEqual([1]);
    d.undo();
    expect(on()).toEqual([2]);
    for (const want of [[1], [2], []]) { d.redo(); expect(on()).toEqual(want); }
  });

  it('follows a change made to the text of several slides at once', () => {
    const { d, on } = deckOf('One\nTwo\nThree', [2]);
    d.editSlides('Replace All', [0], (doc) => { for (const c of [...doc.captions.values()]) doc.updateCaption(c.id, { runs: [{ text: 'Two\nThree' }] }); });
    expect(on()).toEqual([1]);
    d.undo();
    expect(on()).toEqual([2]);
    d.redo();
    expect(on()).toEqual([1]);
  });

  it('leaves what played With a deleted paragraph to start as that did', () => {
    const list: Anim[] = [only(0), only(1), { ...only(2), start: 'with' }];
    const now = followParas(list, () => ({ was: ['A', 'B', 'b1'], now: ['A', 'b1'] }));
    expect(now.map((a) => [a.target.para, a.start])).toEqual([[0, 'click'], [1, 'click']]);
    expect(followParas(list, () => null)).toBe(list);
  });

  it('is not written for a paragraph the text box doesn\'t have', async () => {
    const doc = textDoc('One'), id = [...doc.captions.keys()][0];
    const bytes = await save([{ id: 1, layout: 'blank', doc, notes: '', anims: [{ ...only(2), target: { kind: 'caption', id, para: 2 } }] }]);
    expect(slideXml(bytes)).not.toContain('<p:pRg');
  });
});

describe('PowerPoint animations ▸ By 1st Level Paragraphs', () => {
  // bullets A (a1, a2) and B: two clicks
  const clicks: Eff[][] = [[{ st: 0, node: 'click' }, { st: 1, node: 'with' }, { st: 2, node: 'with' }], [{ st: 3, node: 'click' }]];
  it('brings each sub-bullet in with its bullet, and saves it so', async () => {
    const r = await readTimed(textDoc('A\na1\na2\nB', { paras: [{ list: 'bullet' }, { list: 'bullet', level: 1 }, { list: 'bullet', level: 1 }, { list: 'bullet' }] }), clicks);
    expect(summary(r.anims)).toEqual([[0, 'click', false], [1, 'with', false], [2, 'with', false], [3, 'click', false]]);
    expect(played(r.doc, r.anims)).toEqual([[0, 1, 2], [3]]);
    const bytes = await r.resave();
    expect(slideXml(bytes)).toContain('build="p"');
    expect([...slideXml(bytes).matchAll(/nodeType="(\w+)Effect"/g)].map((m) => m[1])).toEqual(['click', 'with', 'with', 'click']);
    expect(again(bytes).anims).toEqual(r.anims);
  });

  it('keeps paragraphs that all start the same way as one animation By Paragraph', async () => {
    for (const node of ['click', 'after'] as const) {
      const r = await readTimed(textDoc('A\nB\nC'), [0, 1, 2].map((st) => [{ st, node }]));
      expect(summary(r.anims)).toEqual([[undefined, node, true]]);
      expect(again(await r.resave()).anims).toEqual(r.anims);
    }
  });

  it('keeps each paragraph\'s own delay', async () => {
    const r = await readTimed(textDoc('A\nB'), [[{ st: 0, node: 'click', delay: 500 }], [{ st: 1, node: 'click', delay: 500 }]]);
    expect(r.anims.map((a) => a.delay)).toEqual([0.5, 0.5]);
  });
});

// ---------------------------------------------------------------- Content with Caption

const LST = '<a:lvl1pPr marL="0" indent="0"><a:buNone/><a:defRPr sz="1600"/></a:lvl1pPr>';
/** PowerPoint's Content with Caption: its file lists the title, the content (right), then the caption (left, under the title). */
const captionLayout = (): LayoutDef => ({
  id: 'x-caption' as LayoutDef['id'], name: 'Content with Caption', pptType: 'objTx',
  boxes: [
    { ph: 'title', x: 0.0688, y: 0.0667, w: 0.3226, h: 0.2333, justify: 'left' },
    { ph: 'body', x: 0.4252, y: 0.144, w: 0.5063, h: 0.7106, justify: 'left' },
    { ph: 'body', x: 0.0688, y: 0.3, w: 0.3226, h: 0.5561, justify: 'left', pptType: 'body', lst: LST },
  ],
});
async function captionDeck(): Promise<Deck> {
  const master: Master = { ...defaultMaster(), layouts: [captionLayout()] };
  const doc = new Doc();
  const [, content, caption] = captionLayout().boxes;
  const at = (b: typeof content) => ({ x: b.x * WIDE.w, y: b.y * WIDE.h + 20, wrap: b.w * WIDE.w, boxH: b.h * WIDE.h, justify: 'left' as const, ph: 'body' as const });
  doc.bulk(() => {
    doc.addCaption({ ...at(content), runs: [{ text: 'The content' }] });
    doc.addCaption({ ...at(caption), runs: [{ text: 'The caption' }] });
  });
  const got = readPptx(await save([{ id: 1, layout: 'x-caption' as LayoutDef['id'], doc, notes: '' }], { master }));
  const d = new Deck(new Doc());
  d.load(got.slides.map((s) => d.makeSlide(s.layout, s.contents, s.notes, s, got.master)), got.size, got.master, got.sections, got.settings);
  d.attach();
  return d;
}
const layoutOf = (d: Deck) => d.master.layouts!.find((l) => l.name === 'Content with Caption')!;
const textAt = (d: Deck, side: 'left' | 'right') => words([...d.docOf(0).captions.values()].filter((c) => c.ph === 'body').sort((a, b) => (side === 'left' ? 1 : -1) * (a.x - b.x))[0]);

describe('Content with Caption', () => {
  it('is as it was after Slide Master view is opened and closed', async () => {
    const d = await captionDeck();
    // (its caption moved by hand on the slide)
    const cap = [...d.host.captions.values()].find((c) => words(c) === 'The caption')!;
    d.host.edit('Move', () => d.host.updateCaption(cap.id, { x: cap.x + 30 }));
    const before = structuredClone(layoutOf(d)), slide = JSON.stringify(d.docOf(0).contents());
    d.openMasterView();
    d.closeMasterView();
    expect(layoutOf(d)).toEqual(before);
    expect(JSON.stringify(d.docOf(0).contents())).toBe(slide);
    d.undo();
    expect([...d.host.captions.values()].find((c) => words(c) === 'The caption')!.x).toBeCloseTo(cap.x);
  });

  it('keeps each box\'s kind and text styles when one is moved or deleted there', async () => {
    const d = await captionDeck();
    d.openMasterView(layoutOf(d).id);
    const page = [...d.host.captions.values()].filter((c) => c.ph === 'body').sort((a, b) => b.x - a.x);
    // the content moved to the left of the caption
    d.host.edit('Move', () => d.host.updateCaption(page[0].id, { x: 10 }));
    expect(layoutOf(d).boxes.map((b) => [b.ph, b.pptType, !!b.lst])).toEqual([['title', undefined, false], ['body', undefined, false], ['body', 'body', true]]);
    d.host.edit('Delete', () => d.host.removeCaption(page[0].id));
    expect(layoutOf(d).boxes.map((b) => [b.ph, b.pptType, !!b.lst])).toEqual([['title', undefined, false], ['body', 'body', true]]);
  });

  it('follows a box moved past the other in Slide Master view', async () => {
    const d = await captionDeck();
    d.openMasterView(layoutOf(d).id);
    const content = [...d.host.captions.values()].filter((c) => c.ph === 'body').sort((a, b) => b.x - a.x)[0];
    d.host.edit('Move', () => d.host.updateCaption(content.id, { x: 10 }));
    d.closeMasterView();
    expect(textAt(d, 'left')).toBe('The content');
  });

  it('keeps its texts on their sides when Change Slide Size is used', async () => {
    const d = await captionDeck();
    expect([textAt(d, 'left'), textAt(d, 'right')]).toEqual(['The caption', 'The content']);
    d.setSize({ ...STANDARD }, 'fit');
    expect([textAt(d, 'left'), textAt(d, 'right')]).toEqual(['The caption', 'The content']);
    d.undo();
    expect([textAt(d, 'left'), textAt(d, 'right')]).toEqual(['The caption', 'The content']);
  });
});

// ---------------------------------------------------------------- table style, narration

describe('Medium Style 2 - Accent 2', () => {
  // [MS-OE376], Part 4 Section 5.1.6.10, tableStyleId; LibreOffice's list of the styles has the same id
  const ACCENT2 = '{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}', OLD = '{21E4AEA4-8DFA-4A89-87EB-49C32662AFE8}';
  const cell = (text: string) => ({ runs: [{ text }] });
  const table: TableData = { cols: [100, 100], rows: [[cell('Entry'), cell('Yield')], [cell('1'), cell('82')]], head: 1, lines: 'acs', style: 'pp-medium2-2', look: { header: true, bandRows: true } };
  const file = () => { const doc = new Doc(); doc.bulk(() => { doc.addShape({ kind: 'table', x1: 40, y1: 40, x2: 240, y2: 90, table } as never); }); return save([{ id: 1, layout: 'blank', doc, notes: '' }]); };
  const styleOf = (bytes: Uint8Array) => readPptx(bytes).slides[0].contents.shapes[0].table?.style;

  it('is written with PowerPoint\'s own id', async () => {
    const bytes = await file();
    expect(slideXml(bytes)).toContain(`<a:tableStyleId>${ACCENT2}</a:tableStyleId>`);
    expect(styleOf(bytes)).toBe('pp-medium2-2');
  });

  it('is read from a PowerPoint table, and from the id once saved here', async () => {
    // (as PowerPoint makes it: nothing of ours with it)
    const plain = edited(await file(), 'ppt/slides/slide1.xml', (x) => x.replace(/(<p:graphicFrame>.*?)<p:custDataLst>.*?<\/p:custDataLst>/s, '$1'));
    expect(styleOf(plain)).toBe('pp-medium2-2');
    expect(styleOf(edited(plain, 'ppt/slides/slide1.xml', (x) => x.replace(ACCENT2, OLD)))).toBe('pp-medium2-2');
  });
});

describe('a Medium Style 2 - Accent 2 table saved before its id was PowerPoint\'s', () => {
  // (as those files have it: the old id in the table, and our copy of the table beside it, whose prints were made with that id)
  const OLD = '{21E4AEA4-8DFA-4A89-87EB-49C32662AFE8}', NOW = '{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}';
  const table: TableData = {
    cols: [100, 100], pad: { left: 9, right: 9, top: 0, bottom: 0 }, head: 1, lines: 'acs', style: 'pp-medium2-2', look: { header: true, bandRows: true },
    rows: [[{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield' }] }], [{ runs: [{ text: 'H2O', formula: true }], fig: { w: 80, h: 60 } }, { runs: [{ text: '82' }], valign: 'center' }]],
  };
  const old = async () => {
    const doc = new Doc();
    doc.bulk(() => { doc.addShape({ kind: 'table', x1: 40, y1: 40, x2: 240, y2: 90, table } as never); });
    const real = Object.entries(PPT_STYLE_IDS);
    // (written with the list of ids as it was)
    for (const [k] of real) delete PPT_STYLE_IDS[k];
    for (const [k, v] of real) if (k !== NOW) PPT_STYLE_IDS[k] = v;
    try { return await save([{ id: 1, layout: 'blank', doc, notes: '' }]); } finally {
      for (const [k] of real) delete PPT_STYLE_IDS[k];
      for (const [k, v] of real) PPT_STYLE_IDS[k] = v;
    }
  };

  it('comes back as it was saved, with what only our own copy has', async () => {
    const bytes = await old();
    expect(slideXml(bytes)).toContain(OLD);
    expect(slideXml(bytes)).not.toContain(NOW);
    const r = again(bytes);
    expect(r.got.slides[0].contents.shapes[0].table).toEqual(table);
    const now = await r.resave();
    expect(slideXml(now)).toContain(NOW);
    expect(again(now).got.slides[0].contents.shapes[0].table).toEqual(table);
  });

  it('is still PowerPoint\'s where its style or a fill was changed there', async () => {
    const got = again(edited(await old(), 'ppt/slides/slide1.xml', (x) => x.replace(OLD, '{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}')));
    expect(got.got.slides[0].contents.shapes[0].table?.style).toBe('pp-medium2-3');
  });
});

describe('Set Up Show', () => {
  const file = async (showPr: string) => edited(await save([{ id: 1, layout: 'blank', doc: textDoc('One'), notes: '' }]), 'ppt/presProps.xml', (x) => x.replace(/<p:showPr.*<\/p:showPr>/s, '').replace('</p:presentationPr>', `${showPr}</p:presentationPr>`));
  it('plays no narration when the file\'s settings don\'t turn it on', async () => {
    const got = readPptx(await file('<p:showPr><p:present/><p:sldAll/></p:showPr>'));
    expect(got.settings?.show).toEqual({ type: 'speaker', noNarration: true });
    const again = await save([{ id: 1, layout: 'blank', doc: textDoc('One'), notes: '' }], { settings: got.settings });
    expect(strFromU8(unzipSync(again)['ppt/presProps.xml'])).toContain('showNarration="0"');
    expect(readPptx(again).settings?.show).toEqual(got.settings?.show);
  });
  it('plays it when they do, and when the file has none', async () => {
    expect(readPptx(await file('<p:showPr showNarration="1"><p:present/><p:sldAll/></p:showPr>')).settings?.show?.noNarration).toBeUndefined();
    expect(readPptx(await save([{ id: 1, layout: 'blank', doc: textDoc('One'), notes: '' }])).settings?.show?.noNarration).toBeUndefined();
  });
});

// ---------------------------------------------------------------- a slide read in part

describe('a slide read in part', () => {
  const readFaulty = (bytes: Uint8Array) => { fault.on = true; try { return readPptx(bytes); } finally { fault.on = false; } };

  it('keeps its animations when the failure comes after they were read', async () => {
    const doc = textDoc('One');
    const id = [...doc.captions.keys()][0];
    const got = readFaulty(await save([{ id: 1, layout: 'blank', doc, notes: '', anims: [newAnim({ kind: 'caption', id }, 'wipe')] } as SlideData]));
    expect(got.warnings).toContain('Part of slide 1 could not be read; what was read of it came in, but not its background.');
    expect(got.slides[0].anims?.map((a) => [a.effect, a.target.id])).toEqual([['wipe', id]]);
  });

  it('keeps them when the failure is in the last thing read, its structures\' pictures', async () => {
    const doc = textDoc('One');
    const id = [...doc.captions.keys()][0];
    doc.bulk(() => { const a = doc.addAtom(300, 300), b = doc.addAtom(320, 300); doc.addBond(a.id, b.id); });
    const bytes = await writePptx({ size: { ...WIDE }, master: defaultMaster(), slides: [{ id: 1, layout: 'blank', doc, notes: '', anims: [newAnim({ kind: 'caption', id }, 'wipe')] } as SlideData] },
      { ...opts, async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; } });
    fault.picture = true;
    let got: ReturnType<typeof readPptx>;
    try { got = readPptx(bytes); } finally { fault.picture = false; }
    expect(got.warnings.some((w) => w.startsWith('Part of slide 1 could not be read'))).toBe(true);
    expect(got.slides[0].anims?.map((a) => a.effect)).toEqual(['wipe']);
  });

  it('shows the layout\'s items when it failed before any of its things were read', async () => {
    const bytes = await save([{ id: 1, layout: 'blank', doc: textDoc('One'), notes: '', ownItems: true } as SlideData]);
    fault.tree = true;
    try { expect(readPptx(bytes).slides[0].ownItems).toBeUndefined(); } finally { fault.tree = false; }
  });

  it('still has its own copies of the layout items, not the layout\'s too', async () => {
    const got = readFaulty(await save([{ id: 1, layout: 'blank', doc: textDoc('One'), notes: '', ownItems: true } as SlideData]));
    expect(got.warnings.some((w) => w.startsWith('Part of slide 1 could not be read'))).toBe(true);
    expect(got.slides[0].ownItems).toBe(true);
  });
});
