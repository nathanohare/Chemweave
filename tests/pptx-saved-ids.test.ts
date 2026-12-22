// @vitest-environment jsdom
//
// A slide saved here reads back with the ids its things were saved with, so a deck opened and saved
// again writes the same ids (corpus check R1: on a deck from PowerPoint with a text box before a
// ChemDraw object, the second save gave the text box another sid and the object's bonds other
// ids in the slide's links), and what the slide's tags name by id names the same things. Group
// numbers stay too.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Contents } from '../src/model';
import { Deck, defaultMaster } from '../src/deck/deck';
import type { Anim } from '../src/deck/animation';
import { writePptx, TAG, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { Package, NS, REL } from '../src/io/ooxml';
import { cdxmlToCdx } from '../src/io/cdx';
import { chemdrawObject, OLE_REL, CHEMDRAW_PROG } from '../src/io/ole-object';
import { oleIds, oleIdsBack, readOleIds, OLE_IDS_MOST, type MergedIds } from '../src/io/ole-kept';
import { followIds, READING_IDS } from '../src/io/remap-refs';
import { extractDrawing, holdsRef } from '../src/io/extract-drawing';
import { withoutHidden } from '../src/live/visible';
import { insertDrawing, nativeDrawing, nativeDrawingText } from '../src/io/clipboard';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; },
  async svgToPng() { return PNG; },
};
const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const E = 12700;
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/></a:xfrm>`;
const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
const para = (t: string) => `<a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>${t}</a:t></a:r></a:p>`;

/** Propane as ChemDraw keeps it in its object (CDX). */
const PROPANE = cdxmlToCdx('<?xml version="1.0"?><CDXML BoundingBox="0 0 30 10"><page><fragment><n id="1" p="100 100"/><n id="2" p="112.5 92.8"/><n id="3" p="125 100"/><b B="1" E="2"/><b B="2" E="3"/></fragment></page></CDXML>');

/**
 * A one-slide deck as PowerPoint saves one: the title, a text box, then a ChemDraw object (in
 * that order on the slide, as PowerPoint stacks them; a save here writes text over structures).
 */
function powerPointDeck(): Uint8Array {
  const pkg = new Package();
  pkg.defaultType('png', 'image/png');
  pkg.defaultType('bin', 'application/vnd.openxmlformats-officedocument.oleObject');
  pkg.relate('', REL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml';
  const mRel = pkg.relate(P, REL.slideMaster, 'slideMasters/slideMaster1.xml');
  const sRel = pkg.relate(P, REL.slide, 'slides/slide1.xml');
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${mRel}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${sRel}"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  const M = 'ppt/slideMasters/slideMaster1.xml';
  pkg.relate(M, REL.theme, '../theme/theme1.xml');
  pkg.add('ppt/theme/theme1.xml', `${H}<a:theme xmlns:a="${NS.a}" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"/></a:themeElements></a:theme>`, ct('theme'));
  const lRel = pkg.relate(M, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
    `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="${lRel}"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
  const L = 'ppt/slideLayouts/slideLayout1.xml';
  pkg.relate(L, REL.slideMaster, '../slideMasters/slideMaster1.xml');
  pkg.add(L, `${H}<p:sldLayout ${X} type="titleOnly" preserve="1"><p:cSld name="Title Only"><p:spTree>${GRP}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  pkg.add('ppt/media/image1.png', PNG);
  pkg.add('ppt/embeddings/oleObject1.bin', chemdrawObject(PROPANE, CHEMDRAW_PROG));
  const S = 'ppt/slides/slide1.xml';
  pkg.relate(S, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  const ole = pkg.relate(S, OLE_REL, '../embeddings/oleObject1.bin');
  const pic = pkg.relate(S, REL.image, '../media/image1.png');
  pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}` +
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${xf(60, 30, 840, 80)}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${para('Propane')}</p:txBody></p:sp>` +
    `<p:sp><p:nvSpPr><p:cNvPr id="3" name="TextBox 2"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(60, 400, 300, 40)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="none"/><a:lstStyle/>${para('Three carbons')}</p:txBody></p:sp>` +
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Object 3"/><p:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
    `<p:xfrm><a:off x="${300 * E}" y="${200 * E}"/><a:ext cx="${120 * E}" cy="${60 * E}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">` +
    `<p:oleObj name="CS ChemDraw Drawing" r:id="${ole}" imgW="${120 * E}" imgH="${60 * E}" progId="${CHEMDRAW_PROG}"><p:embed/>` +
    `<p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${pic}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr>${xf(300, 200, 120, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>` +
    `</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}

/** A slide's drawing as the app opens it. */
function docOf(got: PptxRead, k = 0): Doc {
  const d = new Doc();
  d.style = { ...got.master.drawing };
  d.restoreContents(got.slides[k].contents);
  return d;
}

/** The deck read saved again, as the app saves it (its drawings, animations and kept objects). */
function resave(got: PptxRead): Promise<Uint8Array> {
  const slides = got.slides.map((s, k) => ({ layout: s.layout, doc: docOf(got, k), notes: s.notes, notesKept: s.notesKept, ...(s.anims ? { anims: s.anims } : {}) }));
  return writePptx({ size: got.size, master: got.master, slides, oleKept: got.oleKept } as DeckData, opts);
}

function save(doc: Doc, anims?: Anim[]): Promise<Uint8Array> {
  return writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '', ...(anims ? { anims } : {}) }] }, opts);
}

/** Every one of Chemweave's tags in a saved deck, by part and name. */
function tagsIn(bytes: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [part, b] of Object.entries(unzipSync(bytes))) {
    if (!/^ppt\/tags\/tag\d+\.xml$/.test(part)) continue;
    for (const m of strFromU8(b).matchAll(/<p:tag name="([^"]+)" val="([^"]*)"\/>/g)) out[`${part} ${m[1]}`] = m[2];
  }
  return out;
}

/** Each kind's ids, in order. */
const idsOf = (c: Contents) => ({ atoms: c.atoms.map((x) => x.id), bonds: c.bonds.map((x) => x.id), captions: c.captions.map((x) => x.id), arrows: c.arrows.map((x) => x.id), shapes: c.shapes.map((x) => x.id) });

describe('a slide saved here reads back with the ids it was saved with', () => {
  it('keeps a ChemDraw object hidden in the Selection Pane hidden (coordinators #868)', async () => {
    // (xsd:boolean: "true" as well as "1", ECMA-376 part 1, 19.3.1.12 cNvPr)
    const files = unzipSync(powerPointDeck());
    files['ppt/slides/slide1.xml'] = strToU8(strFromU8(files['ppt/slides/slide1.xml']).replace('<p:cNvPr id="4" name="Object 3"/>', '<p:cNvPr id="4" name="Object 3" hidden="true"/>'));
    const first = readPptx(zipSync(files));
    // (hidden is the object's own, on every part of it: OleMark, coordinators #952)
    expect(first.oleKept?.size).toBe(1);
    expect(first.slides[0].contents.atoms.length).toBeGreaterThan(0);
    expect(first.slides[0].contents.atoms.every((a) => a.ole?.hidden === true)).toBe(true);
    const slide = strFromU8(unzipSync(await resave(first))['ppt/slides/slide1.xml']);
    expect(slide).toMatch(/<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="\d+" name="Object 3" hidden="1"/);
  });

  it('saves a PowerPoint slide with a text box before a ChemDraw object the same way twice', async () => {
    const first = readPptx(powerPointDeck());
    expect(first.oleKept?.size).toBe(1);
    const once = await resave(first);
    // (the object kept as PowerPoint had it, with the ids its things have here beside it)
    const tags = tagsIn(once);
    const ids = Object.entries(tags).find(([k]) => k.endsWith(` ${TAG.oleIds}`))?.[1];
    expect(ids).toBeDefined();
    expect(readOleIds(ids!.replaceAll('&quot;', '"'))).toEqual({ ...{ a: [], b: [], c: [], r: [], s: [] }, a: idsOf(first.slides[0].contents).atoms, b: idsOf(first.slides[0].contents).bonds });
    const second = readPptx(once);
    expect(idsOf(second.slides[0].contents)).toEqual(idsOf(first.slides[0].contents));
    const twice = await resave(second);
    expect(tagsIn(twice)).toEqual(tags);
    expect(tagsIn(await resave(readPptx(twice)))).toEqual(tags);
  });

  it('gives text, shapes, structures and connectors the ids they had, and keeps what names them by id', async () => {
    const doc = new Doc();
    doc.style = { ...defaultMaster().drawing } as Doc['style'];
    let cap = 0, rect = 0, arrow = 0;
    const atoms: number[] = [];
    doc.edit('make', () => {
      // (text made first: a save writes it last, over the structure)
      cap = doc.addCaption({ x: 400, y: 300, runs: [{ text: 'ethanol' }] }).id;
      rect = doc.addShape({ kind: 'rect', x1: 40, y1: 40, x2: 120, y2: 90 }).id;
      const a = doc.addAtom(400, 250, 6), b = doc.addAtom(414.4, 250, 6), o = doc.addAtom(421.6, 237.5, 8);
      doc.addBond(a.id, b.id, 1);
      doc.addBond(b.id, o.id, 1);
      atoms.push(a.id, b.id, o.id);
      arrow = doc.addArrow({ tail: { x: 200, y: 300 }, head: { x: 300, y: 300 } }).id;
      doc.updateCaption(cap, { attach: { atoms: [a.id], side: 'below', gap: 6, shift: 0, role: 'caption' } });
    });
    const fade: Anim = { target: { kind: 'caption', id: cap }, effect: 'fade', start: 'click', dur: 0.5, delay: 0 };
    const back = readPptx(await save(doc, [fade])).slides[0];
    const was = idsOf(doc.contents());
    // (each in its own drawing order, which a save may change: the ids are the same)
    const now = idsOf(back.contents);
    for (const k of Object.keys(was) as (keyof typeof was)[]) expect([...now[k]].sort((p, q) => p - q)).toEqual([...was[k]].sort((p, q) => p - q));
    const got = back.contents;
    expect(got.captions.find((c) => c.id === cap)?.runs[0].text).toBe('ethanol');
    expect(got.shapes.find((s) => s.id === rect)?.kind).toBe('rect');
    expect(got.arrows.map((r) => r.id)).toEqual([arrow]);
    expect(got.atoms.find((a) => a.id === atoms[2])?.z).toBe(8);
    // the caption still tied to the structure's first atom, and its animation still its own
    expect(got.captions.find((c) => c.id === cap)?.attach?.atoms).toEqual([atoms[0]]);
    expect(back.anims?.map((a) => a.target)).toEqual([{ kind: 'caption', id: cap }]);
    // and no id is left as it was while reading
    expect(JSON.stringify(got)).not.toContain(String(READING_IDS).slice(0, 6));
  });

  it('gives a thing added in PowerPoint, and a copy of one saved here, ids after the saved ones', async () => {
    const doc = new Doc();
    doc.style = { ...defaultMaster().drawing } as Doc['style'];
    doc.edit('make', () => {
      for (let k = 0; k < 4; k++) doc.addShape({ kind: 'rect', x1: 10, y1: 10, x2: 20, y2: 20 });
      doc.addCaption({ x: 100, y: 100, runs: [{ text: 'saved here' }] });
    });
    const saved = await save(doc);
    const top = Math.max(...doc.contents().captions.map((c) => c.id), ...doc.contents().shapes.map((s) => s.id));
    // in PowerPoint: the text box copied (its tags and all), and a text box of PowerPoint's own added
    const files = unzipSync(saved);
    const S = 'ppt/slides/slide1.xml';
    const xml = strFromU8(files[S]);
    const box = [...xml.matchAll(/<p:sp>(?:(?!<p:sp>)[\s\S])*?<\/p:sp>/g)].map((m) => m[0]).find((sp) => sp.includes('saved here'))!;
    expect(box).toBeDefined();
    const theirs = `<p:sp><p:nvSpPr><p:cNvPr id="90" name="TextBox 89"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(300, 300, 100, 30)}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${para('added in PowerPoint')}</p:txBody></p:sp>`;
    files[S] = strToU8(xml.replace('</p:spTree>', `${box.replace(/<p:cNvPr id="\d+"/, '<p:cNvPr id="91"')}${theirs}</p:spTree>`));
    const got = readPptx(zipSync(files)).slides[0].contents;
    const texts = got.captions.map((c) => ({ id: c.id, text: c.runs.map((r) => r.text).join('') }));
    expect(texts.map((t) => t.text).sort()).toEqual(['added in PowerPoint', 'saved here', 'saved here']);
    const all = [...got.captions, ...got.shapes].map((x) => x.id);
    expect(new Set(all).size).toBe(all.length);
    // the first copy keeps its id; the copy and PowerPoint's own come after every id saved
    const mine = doc.contents().captions[0].id;
    expect(texts.filter((t) => t.text === 'saved here').map((t) => t.id)).toContain(mine);
    for (const t of texts.filter((x) => x.id !== mine)) expect(t.id).toBeGreaterThan(top);
  });

  it('keeps the groups\' numbers', async () => {
    const doc = new Doc();
    doc.style = { ...defaultMaster().drawing } as Doc['style'];
    doc.edit('make', () => {
      for (const grp of [3, 7]) for (let k = 0; k < 2; k++) doc.addShape({ kind: 'rect', x1: 10 + 100 * k, y1: 10 * grp, x2: 50 + 100 * k, y2: 10 * grp + 30, grp });
    });
    const once = await save(doc);
    const first = readPptx(once);
    expect(first.slides[0].contents.shapes.map((s) => s.grp)).toEqual([3, 3, 7, 7]);
    const twice = await resave(first);
    expect(tagsIn(twice)).toEqual(tagsIn(once));
  });

  it('leaves out of a group what was dragged out of it in PowerPoint, its tag saying the group it was in', async () => {
    const doc = new Doc();
    doc.style = { ...defaultMaster().drawing } as Doc['style'];
    doc.edit('make', () => {
      for (let k = 0; k < 3; k++) doc.addShape({ kind: 'rect', x1: 10 + 100 * k, y1: 10, x2: 50 + 100 * k, y2: 40, grp: 3, name: `Box ${'ABC'[k]}` });
    });
    const files = unzipSync(await save(doc));
    const S = 'ppt/slides/slide1.xml';
    const xml = strFromU8(files[S]);
    // the last box taken out of the group, to the front
    const grp = /<p:grpSp>[\s\S]*<\/p:grpSp>/.exec(xml)![0];
    const last = [...grp.matchAll(/<p:sp>(?:(?!<p:sp>)[\s\S])*?<\/p:sp>/g)].map((m) => m[0]).find((sp) => sp.includes('Box C'))!;
    expect(last).toBeDefined();
    files[S] = strToU8(xml.replace(grp, grp.replace(last, '') + last));
    const got = readPptx(zipSync(files)).slides[0].contents.shapes;
    const of = (n: string) => got.find((x) => x.name === n)!.grp;
    expect(of('Box A')).toBe(of('Box B'));
    expect(of('Box C')).not.toBe(of('Box A'));
  });

  it('gives a ChemDraw object changed in ChemDraw since new ids', async () => {
    const once = await resave(readPptx(powerPointDeck()));
    const files = unzipSync(once);
    const part = Object.keys(files).find((p) => p.startsWith('ppt/embeddings/'))!;
    // (now ethane: two atoms and a bond, where the ids saved are for three and two)
    files[part] = chemdrawObject(cdxmlToCdx('<?xml version="1.0"?><CDXML BoundingBox="0 0 20 0"><page><fragment><n id="1" p="100 100"/><n id="2" p="114.4 100"/><b B="1" E="2"/></fragment></page></CDXML>'), CHEMDRAW_PROG);
    const got = readPptx(zipSync(files)).slides[0].contents;
    expect(got.atoms).toHaveLength(2);
    const all = [...got.atoms, ...got.bonds, ...got.captions].map((x) => x.id);
    expect(new Set(all).size).toBe(all.length);
    expect(all.every((id) => id < READING_IDS)).toBe(true);
  });

  it('gives a ChemDraw object copied in PowerPoint ids of its own, the first keeping those saved', async () => {
    const once = await resave(readPptx(powerPointDeck()));
    const was = readPptx(once).slides[0].contents;
    const files = unzipSync(once);
    const S = 'ppt/slides/slide1.xml';
    const xml = strFromU8(files[S]);
    // (the object's frame and its tags copied, as PowerPoint's Duplicate does, and put after it)
    const frame = /<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/.exec(xml)![0];
    expect(frame).toContain('oleObj');
    files[S] = strToU8(xml.replace('</p:spTree>', `${frame.replace(/<p:cNvPr id="\d+"/, '<p:cNvPr id="95"')}</p:spTree>`));
    const got = readPptx(zipSync(files)).slides[0].contents;
    expect(got.atoms).toHaveLength(2 * was.atoms.length);
    const all = [...got.atoms, ...got.bonds, ...got.captions, ...got.shapes].map((x) => x.id);
    expect(new Set(all).size).toBe(all.length);
    for (const a of was.atoms) expect(got.atoms.map((x) => x.id)).toContain(a.id);
    const top = Math.max(...[...was.atoms, ...was.bonds, ...was.captions, ...was.shapes].map((x) => x.id));
    expect(got.atoms.filter((a) => !was.atoms.some((w) => w.id === a.id)).every((a) => a.id > top)).toBe(true);
  });

  it('names nothing in place of a thing deleted in PowerPoint, though something new now has its id', async () => {
    const doc = new Doc();
    doc.style = { ...defaultMaster().drawing } as Doc['style'];
    let r1 = 0, r2 = 0;
    doc.edit('make', () => {
      r1 = doc.addArrow({ tail: { x: 100, y: 100 }, head: { x: 200, y: 150 }, elbow: true }).id;
      r2 = doc.addArrow({ tail: { x: 100, y: 300 }, head: { x: 200, y: 350 }, elbow: true }).id;
      doc.updateArrow(r1, { reagentFor: r2 });
    });
    expect(r2).toBeGreaterThan(r1);
    const files = unzipSync(await save(doc));
    const S = 'ppt/slides/slide1.xml';
    const xml = strFromU8(files[S]);
    // in PowerPoint: the second connector deleted, and a line of PowerPoint's own drawn
    const cxns = [...xml.matchAll(/<p:cxnSp>[\s\S]*?<\/p:cxnSp>/g)].map((m) => m[0]);
    expect(cxns).toHaveLength(2);
    const theirs = `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="90" name="Straight Connector 89"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${xf(400, 100, 100, 0)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></p:spPr></p:cxnSp>`;
    files[S] = strToU8(xml.replace(cxns[1], '').replace('</p:spTree>', `${theirs}</p:spTree>`));
    const got = readPptx(zipSync(files)).slides[0].contents;
    expect(got.arrows.map((r) => r.id)).toEqual([r1]);
    // (PowerPoint's line takes the id after the last one still there, the deleted one's)
    expect([...got.arrows, ...got.shapes].map((x) => x.id).sort((p, q) => p - q)).toEqual([r1, r2]);
    expect(got.arrows[0].reagentFor).toBeUndefined();
  });
});

describe('the ids of a kept ChemDraw object', () => {
  it('writes them by kind in the order a reading makes them, runs as their first and last', () => {
    const doc = new Doc();
    const sel = { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    doc.bulk(() => {
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(10, 0, 6), c = doc.addAtom(20, 0, 6);
      // (a multicentre point comes after the atoms, as mergeDrawing makes it)
      const m = doc.addAtom(10, 0, 6, { multi: [a.id, b.id] });
      const d = doc.addAtom(30, 0, 6);
      for (const x of [a, b, c, m, d]) sel.atoms.add(x.id);
      sel.bonds.add(doc.addBond(c.id, d.id, 1).id);
    });
    expect(JSON.parse(oleIds(doc, sel))).toEqual({ a: [[1, 3], 5, 4], b: [6] });
    expect(readOleIds(oleIds(doc, sel))).toEqual({ a: [1, 2, 3, 5, 4], b: [6], c: [], r: [], s: [] });
  });

  it('writes them by id, whatever order the drawing has them in (as after an undo)', () => {
    const doc = new Doc();
    doc.bulk(() => { doc.addCaption({ id: 9, x: 0, y: 0, runs: [{ text: 'beta' }] }); doc.addCaption({ id: 8, x: 0, y: 20, runs: [{ text: 'alpha' }] }); });
    expect([...doc.captions.keys()]).toEqual([9, 8]);
    const sel = { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set([8, 9]), arrows: new Set<number>(), shapes: new Set<number>() };
    expect(JSON.parse(oleIds(doc, sel))).toEqual({ c: [[8, 9]] });
  });

  it('gives what a reading made the ids only when the counts are the same', () => {
    const made = (a: number[]): MergedIds => ({ a: new Map(a.map((id, i) => [i + 1, id])), b: new Map(), c: new Map(), r: new Map(), s: new Map() });
    const ids = { a: [4, 5], b: [], c: [], r: [], s: [] };
    const got: [string, number, number][] = [];
    oleIdsBack(made([100, 101]), ids, (k, saved, now) => got.push([k, saved, now]));
    expect(got).toEqual([['a', 4, 100], ['a', 5, 101]]);
    got.length = 0;
    oleIdsBack(made([100, 101, 102]), ids, (k, saved, now) => got.push([k, saved, now]));
    expect(got).toEqual([]);
  });

  it('reads no ids from a tag it can\'t trust', () => {
    for (const bad of ['', 'nope', '[]', '{"a":5}', '{"a":[[3,1]]}', '{"a":[[1,2000000]]}', '{"a":[0]}', '{"a":[1.5]}', '{"b":["x"]}']) expect(readOleIds(bad), bad).toBeNull();
    expect(readOleIds('{}')).toEqual({ a: [], b: [], c: [], r: [], s: [] });
    // (nor too many in all, in runs of any length)
    const many = JSON.stringify({ a: Array.from({ length: 30 }, () => [1, 1_000_000]) });
    expect(readOleIds(many)).toBeNull();
    expect(readOleIds(JSON.stringify({ a: [[1, OLE_IDS_MOST]] }))?.a).toHaveLength(OLE_IDS_MOST);
    expect(readOleIds(JSON.stringify({ a: [[1, OLE_IDS_MOST]], b: [1] }))).toBeNull();
  });
});

describe('the ids given while reading, followed through', () => {
  const R = READING_IDS;
  const back = new Map([[R, 5], [R + 1, 9]]);

  it('puts the ids things now have in place of those, wherever they are named', () => {
    const v = {
      id: R, list: [R + 1, 3, R], step: { reactants: [`a${R}`], products: [`c${R + 1}`, 'c3'] },
      byId: { [String(R + 1)]: 'x' }, nested: [{ to: { shape: R + 1, port: 2 } }],
    };
    expect(followIds(v, back)).toEqual({
      id: 5, list: [9, 3, 5], step: { reactants: ['a5'], products: ['c9', 'c3'] },
      byId: { 9: 'x' }, nested: [{ to: { shape: 9, port: 2 } }],
    });
  });

  it('leaves ids as saved, other numbers and text, and what isn\'t a plain value, as they are', () => {
    const bytes = new Uint8Array([1, 2, 3]);
    // (text that looks like a step's role is still text: a run's, or a key)
    const v = { link: { front: 5, back: 6 }, x: 12.5, when: 1764400000000, text: `costs ${R} dollars`, runs: [{ text: `c${R}` }], [`a${R}`]: 1, word: 'a12', other: R + 7, bytes };
    const got = followIds(v, back);
    expect(got).toEqual(v);
    expect(got.bytes).toBe(bytes);
    // (a key a file named "__proto__" stays a key)
    const odd = followIds(JSON.parse('{"__proto__":{"id":1099511627776}}') as Record<string, unknown>, back);
    expect(Object.keys(odd)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(odd)).toBe(Object.prototype);
  });
});

describe('what a ChemDraw object on a slide holds that is not shown here (Doc.kept)', () => {
  /** Propane with two plain bracketed groups: one naming its first two atoms and the structure, one naming nothing. */
  const WITH_KEPT = cdxmlToCdx('<?xml version="1.0"?><CDXML BoundingBox="0 0 30 10"><page><fragment id="9"><n id="1" p="100 100"/><n id="2" p="112.5 92.8"/><n id="3" p="125 100"/><b id="4" B="1" E="2"/><b id="5" B="2" E="3"/></fragment>'
    + '<bracketedgroup id="40" BracketedObjectIDs="1 2 9"/><bracketedgroup id="41"/></page></CDXML>');
  const deckWithKept = () => {
    const files = unzipSync(powerPointDeck());
    files['ppt/embeddings/oleObject1.bin'] = chemdrawObject(WITH_KEPT, CHEMDRAW_PROG);
    return readPptx(zipSync(files));
  };
  const opened = (got: PptxRead): Deck => {
    const deck = new Deck(new Doc());
    deck.load(got.slides.map((s) => deck.makeSlide(s.layout, s.contents, s.notes)), got.size, got.master);
    return deck;
  };
  const written = (deck: Deck, got: PptxRead) => writePptx({ size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ layout: s.layout, doc: deck.docOf(i), notes: s.notes })), oleKept: got.oleKept } as DeckData, opts);
  /** Both groups are there, the first naming two atoms and the whole structure of this drawing. */
  const whole = (d: Doc) => {
    const named = d.kept.filter((k) => Object.keys(k.refs).length), bare = d.kept.filter((k) => !Object.keys(k.refs).length);
    expect([named.length, bare.length]).toEqual([1, 1]);
    const refs = Object.values(named[0].refs);
    expect(refs.filter((r) => /^a\d+$/.test(r))).toHaveLength(2);
    expect(refs.filter((r) => r.startsWith('frag:'))).toHaveLength(1);
    for (const r of refs) expect(holdsRef(d, r), r).toBe(true);
    // (the structure by all its atoms: with the first two gone the third still stands for it)
    const frag = refs.find((r) => r.startsWith('frag:'))!;
    const last = new Doc();
    last.bulk(() => { const a = [...d.atoms.values()][2]; last.addAtom(a.x, a.y, a.z, { ...a }); });
    expect(holdsRef(last, frag)).toBe(true);
  };

  it('is saved with the object once it is changed on the slide, after Undo and Redo, and by each save after', async () => {
    let got = deckWithKept();
    for (const dx of [8, 5]) {
      const deck = opened(got), d = deck.docOf(0);
      whole(d);
      const a = [...d.atoms.values()][0], x = a.x + dx;
      d.edit('Move', () => d.updateAtom(a.id, { x }));
      expect(d.undo()).toBe(true);
      expect(d.redo()).toBe(true);
      whole(d);
      const bytes = await written(deck, got);
      // (in the object ChemDraw opens and in the drawing kept beside it)
      const tag = Object.entries(tagsIn(bytes)).find(([k]) => k.endsWith(` ${TAG.cdxml}`))![1];
      expect(tag.match(/bracketedgroup /g)).toHaveLength(2);
      got = readPptx(bytes);
      const back = docOf(got);
      whole(back);
      expect(back.atoms.get(a.id)!.x).toBeCloseTo(x, 1);
    }
  });

  it('is not mixed with another presentation\'s object when that is pasted beside it', () => {
    const here = docOf(deckWithKept()), there = docOf(deckWithKept());
    there.kept = there.kept.map((k) => (Object.keys(k.refs).length ? k : { ...k, xml: k.xml.replace('id="41"', 'id="77"') }));
    expect([...there.atoms.values()][0].ole!.id).toBe([...here.atoms.values()][0].ole!.id);
    const mine = [...here.atoms.keys()];
    const sel = insertDrawing(here, there, { x: 200, y: 200 });
    const part = (ids: Iterable<number>) => extractDrawing(here, { atoms: new Set(ids), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() } as never).kept.filter((k) => !Object.keys(k.refs).length).map((k) => /id="(\d+)"/.exec(k.xml)?.[1]);
    expect(part(mine)).toEqual(['41']);
    expect(part(sel.atoms)).toEqual(['77']);
    // (a copy of the object itself still shares its record)
    const again = docOf(deckWithKept());
    insertDrawing(again, docOf(deckWithKept()), { x: 200, y: 200 });
    expect(again.kept.filter((k) => !Object.keys(k.refs).length)).toHaveLength(1);
  });

  it('goes with a copy of what shows when something else on the slide is hidden, not when part of the object is', () => {
    const d = docOf(deckWithKept());
    const bare = (x: Doc) => x.kept.filter((k) => !Object.keys(k.refs).length).length;
    d.edit('Add', () => d.addCaption({ x: 5, y: 5, justify: 'left', runs: [{ text: 'Step 1' }], hidden: true } as never));
    expect(bare(withoutHidden(d))).toBe(1);
    d.edit('Hide', () => d.updateAtom([...d.atoms.keys()][2], { hidden: true }));
    expect(bare(withoutHidden(d))).toBe(0);
  });

  it('leaves an object that is not changed as the file had it', async () => {
    const got = deckWithKept();
    const bin = unzipSync(await written(opened(got), got))['ppt/embeddings/oleObject1.bin'];
    expect(bin).toEqual(chemdrawObject(WITH_KEPT, CHEMDRAW_PROG));
  });

  it('goes with a duplicated slide, and one Undo of a slide edited as a whole brings it back', async () => {
    const got = deckWithKept();
    const deck = opened(got);
    deck.duplicate([0]);
    expect(deck.slides).toHaveLength(2);
    whole(deck.docOf(0));
    whole(deck.docOf(1));
    const pasted = deck.copySlides([1]).slides[0].contents;
    const d = new Doc();
    d.restoreContents(pasted);
    whole(d);
    // (a state of the slide without them, then the one with them)
    d.restoreContents(new Doc().contents());
    expect(d.kept).toEqual([]);
    d.restoreContents(pasted);
    whole(d);
  });

  it('stays with its own object: not with another one, nor doubled by copies', async () => {
    const d = docOf(deckWithKept());
    d.edit('Draw', () => d.addAtom(900, 500, 8));
    const lone = [...d.atoms.values()].at(-1)!.id;
    const sel = (atoms: number[]) => ({ atoms: new Set(atoms), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
    expect(extractDrawing(d, sel([lone])).kept).toEqual([]);
    const own = [...d.atoms.keys()].filter((id) => id !== lone);
    const part = extractDrawing(d, sel(own));
    whole(part);
    // (through the clipboard, as text)
    const clip = nativeDrawing(nativeDrawingText(part))!;
    whole(clip);
    for (let i = 0; i < 3; i++) insertDrawing(d, clip, { x: 100 + 200 * i, y: 100 });
    expect(d.kept.filter((k) => !Object.keys(k.refs).length)).toHaveLength(1);
    expect(d.kept.filter((k) => Object.keys(k.refs).length)).toHaveLength(4);
    for (let i = 0; i < 3; i++) expect(d.undo()).toBe(true);
    whole(d);
  });

  it('is read from data with anything damaged in it left out', () => {
    const d = new Doc();
    const bad = [null, 3, 'x', { xml: 5, refs: {} }, { xml: '<a/>' }, { xml: '<a/>', refs: ['a1'] }, { xml: '<a/>', refs: { 1: 2 } }, { xml: '<ok/>', refs: { 1: 'a1' }, ole: 'x', more: 1 }];
    d.restoreContents({ ...new Doc().contents(), kept: bad as unknown as Doc['kept'] });
    expect(d.kept).toEqual([{ xml: '<ok/>', refs: { 1: 'a1' } }]);
    d.restoreContents({ ...new Doc().contents(), kept: 'x' as unknown as Doc['kept'] });
    expect(d.kept).toEqual([]);
  });
});
