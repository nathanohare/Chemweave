// @vitest-environment jsdom
//
// PowerPoint files, coordinators batch 807: Strict Open XML percentages ("50%") read as Office
// reads them (#705); a hidden chart stays hidden and keeps its own name (#711); a chart's data workbook never overwrites an
// embedded Excel worksheet (#708); Design-mode text boxes come back as text boxes (#702); layout
// structure pictures inside a group PowerPoint turned are drawn again, not kept unturned (#713).
// Decks are built here in code (written as PowerPoint writes them, not made in PowerPoint).
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc } from '../src/model';
import { Deck, defaultMaster } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { Package, NS, REL } from '../src/io/ooxml';
import { newChartBox } from '../src/sheet/chart-box';
import { boxOf } from '../src/objects';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };

const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const E = 12700;
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/></a:xfrm>`;
const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
const CLRMAP = 'bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"';

/** A one-slide deck shaped like one PowerPoint saves, with `tree` on the slide (and a picture part for r:embed="rIdPic"). */
function powerPointDeck(tree: string): Uint8Array {
  const pkg = new Package();
  pkg.relate('', REL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml';
  const mId = pkg.relate(P, REL.slideMaster, 'slideMasters/slideMaster1.xml');
  const sId = pkg.relate(P, REL.slide, 'slides/slide1.xml');
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${mId}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${sId}"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  const M = 'ppt/slideMasters/slideMaster1.xml';
  const lRel = pkg.relate(M, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}</p:spTree></p:cSld><p:clrMap ${CLRMAP}/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="${lRel}"/></p:sldLayoutIdLst></p:sldMaster>`, ct('presentationml.slideMaster'));
  pkg.relate('ppt/slideLayouts/slideLayout1.xml', REL.slideMaster, '../slideMasters/slideMaster1.xml');
  pkg.add('ppt/slideLayouts/slideLayout1.xml', `${H}<p:sldLayout ${X} type="blank"><p:cSld name="Blank"><p:spTree>${GRP}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  const S = 'ppt/slides/slide1.xml';
  pkg.relate(S, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  const pic = pkg.relate(S, REL.image, '../media/image1.png');
  pkg.add('ppt/media/image1.png', PNG, 'image/png');
  pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${tree.replace(/rIdPic/g, pic)}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}

describe('Strict Open XML percentages (coordinators #705)', () => {
  // ECMA-376 Part 1 (Strict) writes DrawingML percentages with a percent sign ("150%"), where
  // Transitional writes thousandths of a percent ("150000"); [MS-OI29500] says Office reads both.
  const slide = (p: (n: number) => string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="TextBox 1"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(50, 50, 300, 100)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:pPr><a:lnSpc><a:spcPct val="${p(150)}"/></a:lnSpc><a:spcBef><a:spcPct val="${p(50)}"/></a:spcBef></a:pPr><a:r><a:rPr lang="en-US" sz="2000"/><a:t>One</a:t></a:r><a:r><a:rPr lang="en-US" sz="2000" baseline="${p(-25)}"/><a:t>2</a:t></a:r></a:p>` +
    `<a:p><a:pPr><a:lnSpc><a:spcPct val="${p(200)}"/></a:lnSpc></a:pPr><a:r><a:rPr lang="en-US" sz="2000"/><a:t>Two</a:t></a:r></a:p></p:txBody></p:sp>` +
    `<p:pic><p:nvPicPr><p:cNvPr id="3" name="Picture 2"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdPic"><a:alphaModFix amt="${p(60)}"/><a:lum bright="${p(20)}" contrast="${p(-10)}"/></a:blip><a:srcRect l="${p(25)}" t="${p(10)}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr>${xf(400, 50, 200, 150)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>` +
    `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Rectangle 3"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(50, 250, 200, 100)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:gradFill><a:gsLst><a:gs pos="${p(100)}"><a:srgbClr val="0000FF"/></a:gs><a:gs pos="${p(0)}"><a:srgbClr val="FF0000"/></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill></p:spPr></p:sp>`;

  it('read the same as the thousandths a Transitional file writes', () => {
    const transitional = readPptx(powerPointDeck(slide((n) => String(n * 1000)))).slides[0].contents;
    const strict = readPptx(powerPointDeck(slide((n) => `${n}%`))).slides[0].contents;
    // (the Transitional file gives real values, so the comparison means something)
    const cap = transitional.captions[0];
    expect(cap.lineSpacing).toBe(1.5);
    expect(cap.paras?.[1]?.line).toBe(2);
    expect(cap.paras?.[0]?.spaceBefore).toBeGreaterThan(0);
    const pic = transitional.shapes.find((s) => s.kind === 'picture')!;
    expect(pic.crop?.l).toBeCloseTo(0.25);
    expect(pic.crop?.t).toBeCloseTo(0.1);
    expect(cap.runs.find((r) => r.text.startsWith('2'))?.sub).toBe(true);
    expect(pic.fx?.bright).toBeCloseTo(0.2);
    const grad = transitional.shapes.find((s) => s.fill === 'gradient')!;
    expect([grad.fillColor?.toLowerCase(), grad.fill2?.toLowerCase()]).toEqual(['#ff0000', '#0000ff']);
    expect(JSON.stringify(strict)).toBe(JSON.stringify(transitional));
  });
});

/** A part of a package as text. */
const text = (p: Record<string, Uint8Array>, path: string) => strFromU8(p[path]);

describe('charts in a deck', () => {
  it('stay hidden and keep their own names (coordinators #711)', async () => {
    const d = Deck.design(new Doc(), { w: 960, h: 540 });
    const sd = d.docOf(0);
    sd.edit('chart', () => sd.addShape({ kind: 'picture', x1: 100, y1: 80, x2: 460, y2: 296, src: 'data:image/png;base64,AA==', chart: newChartBox('column'), hidden: true, name: 'Yield chart' }));
    const bytes = await writePptx({ size: d.size, master: defaultMaster(), slides: [{ layout: 'blank', doc: sd, notes: '' }] }, opts);
    expect(text(unzipSync(bytes), 'ppt/slides/slide1.xml')).toMatch(/<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="\d+" name="Yield chart" hidden="1"/);
    const back = readPptx(bytes).slides[0].contents.shapes.find((s) => s.chart)!;
    expect(back.hidden).toBe(true);
    expect(back.name).toBe('Yield chart');
  });

  it('never overwrite an embedded Excel worksheet with their own data (coordinators #708)', async () => {
    const sheet = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
    const d = new Doc();
    d.bulk(() => {
      d.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 110, y2: 60, src: `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`, embed: { prog: 'Excel.Sheet.12', part: 'package', ext: 'xlsx', data: `data:application/octet-stream;base64,${Buffer.from(sheet).toString('base64')}` } });
      d.addShape({ kind: 'picture', x1: 200, y1: 80, x2: 460, y2: 296, src: 'data:image/png;base64,AA==', chart: newChartBox('column') });
    });
    const p = unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc: d, notes: '' }] }, opts));
    const books = Object.keys(p).filter((n) => /^ppt\/embeddings\/.*\.xlsx$/.test(n));
    expect(books).toHaveLength(2);
    // the embedded worksheet's own bytes are still in the file, under the name its object names
    const mine = books.filter((n) => p[n].length === sheet.length && p[n].every((b, i) => b === sheet[i]));
    expect(mine).toHaveLength(1);
    const rels = text(p, 'ppt/slides/_rels/slide1.xml.rels');
    expect(rels).toContain(mine[0].replace('ppt/', '../'));
    const chartRels = Object.keys(p).filter((n) => /^ppt\/charts\/_rels\//.test(n)).map((n) => text(p, n)).join('');
    expect(chartRels).not.toContain(mine[0].replace('ppt/', '../'));
  });
});

describe('a Design-mode deck reopened (coordinators #702)', () => {
  it('keeps its text boxes as text boxes', async () => {
    const d = Deck.design(new Doc(), { w: 504, h: 288 });
    const sd = d.docOf(0);
    sd.bulk(() => { sd.addCaption({ x: 40, y: 40, justify: 'left', runs: [{ text: 'Caption words' }], wrap: 200, chem: false }); });
    const bytes = await writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc: sd, notes: '' }], design: true }, opts);
    const back = readPptx(bytes);
    expect(back.design).toBe(true);
    expect(back.slides[0].contents.captions.map((c) => c.runs.map((r) => r.text).join(''))).toEqual(['Caption words']);
    expect(back.slides[0].contents.shapes.filter((s) => s.kind === 'geo')).toHaveLength(0);
  });
});

describe('a structure in a group PowerPoint turned (coordinators #713)', () => {
  /** Picture options that count the pictures drawn. */
  let drawn = 0;
  const drawing: PptxOptions = {
    async picture(doc) {
      const pts = [...doc.atoms.values()];
      if (!pts.length) return null;
      drawn++;
      const b = boxOf(pts);
      return { svg: `<svg xmlns="http://www.w3.org/2000/svg" data-draw="${drawn}"><path d="M0 0"/></svg>`, png: new Uint8Array([...PNG, drawn]), box: { x1: b.x1 - 5, y1: b.y1 - 5, x2: b.x2 + 5, y2: b.y2 + 5 } };
    },
    async svgToPng() { return PNG; },
  };
  const deck = async () => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const L = doc.style.bondLength;
      const a = doc.addAtom(300, 300), b = doc.addAtom(300 + L, 300), c = doc.addAtom(300 + L, 300 + L, 8);
      doc.addBond(a.id, b.id);
      doc.addBond(b.id, c.id);
    });
    return writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, drawing);
  };
  /** The deck with its structure's picture put in a group, turned `rot` degrees as PowerPoint writes it. */
  const grouped = (bytes: Uint8Array, rot: number) => {
    const p = unzipSync(bytes);
    const S = 'ppt/slides/slide1.xml';
    const xml = text(p, S);
    const pic = /<p:pic>[\s\S]*?<\/p:pic>/.exec(xml)![0];
    const off = /<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(pic)!;
    const frame = `<a:off x="${off[1]}" y="${off[2]}"/><a:ext cx="${off[3]}" cy="${off[4]}"/>`;
    const grp = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="90" name="Group 89"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm${rot ? ` rot="${rot * 60000}"` : ''}>${frame}<a:chOff x="${off[1]}" y="${off[2]}"/><a:chExt cx="${off[3]}" cy="${off[4]}"/></a:xfrm></p:grpSpPr>${pic}</p:grpSp>`;
    p[S] = strToU8(xml.replace(pic, grp));
    return zipSync(p);
  };
  const resave = async (bytes: Uint8Array) => {
    const got = readPptx(bytes);
    const doc = new Doc();
    doc.style = { ...got.master.drawing };
    doc.restoreContents(got.slides[0].contents);
    const before = drawn;
    await writePptx({ size: got.size, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }], ...(got.picKept ? { picKept: got.picKept } : {}) }, drawing);
    return drawn - before;
  };

  it('is drawn again on save, as PowerPoint shows it turned', async () => {
    expect(await resave(grouped(await deck(), 90))).toBe(1);
  });

  it('keeps its picture in a group that is not turned', async () => {
    expect(await resave(grouped(await deck(), 0))).toBe(0);
  });
});

describe('structures saved as ChemDraw objects from a reopened deck (coordinators #706)', () => {
  it('are drawn again, so the object gets its preview, not the kept picture', async () => {
    let asked: { emf?: boolean } | undefined;
    let n = 0;
    const drawing: PptxOptions = {
      async picture(doc, want) {
        const pts = [...doc.atoms.values()];
        if (!pts.length) return null;
        n++;
        asked = want;
        const b = boxOf(pts);
        return { svg: `<svg xmlns="http://www.w3.org/2000/svg" data-draw="${n}"><path d="M0 0"/></svg>`, png: new Uint8Array([...PNG, n]), box: { x1: b.x1 - 5, y1: b.y1 - 5, x2: b.x2 + 5, y2: b.y2 + 5 } };
      },
      async svgToPng() { return PNG; },
    };
    const doc = new Doc();
    doc.edit('Draw', () => {
      const L = doc.style.bondLength;
      const a = doc.addAtom(300, 300), b = doc.addAtom(300 + L, 300);
      doc.addBond(a.id, b.id);
    });
    const got = readPptx(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, drawing));
    expect(got.picKept?.size).toBe(1);
    const again = new Doc();
    again.style = { ...got.master.drawing };
    again.restoreContents(got.slides[0].contents);
    const before = n;
    await writePptx({ size: got.size, master: defaultMaster(), slides: [{ layout: 'blank', doc: again, notes: '' }], picKept: got.picKept }, { ...drawing, chemdrawObjects: true });
    expect(n - before).toBe(1);
    expect(asked?.emf).toBe(true);
  });
});

describe('A damaged picture crop in a PowerPoint file', () => {
  it('reads a crop that keeps next to nothing as none, as Word and RTF files\' are read', () => {
    const pic = (l: number, r: number) => `<p:pic><p:nvPicPr><p:cNvPr id="3" name="Picture 2"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdPic"/><a:srcRect l="${l}" r="${r}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xf(50, 50, 200, 150)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
    const cropOf = (l: number, r: number) => readPptx(powerPointDeck(pic(l, r))).slides[0].contents.shapes.find((s) => s.kind === 'picture')?.crop;
    // (thousandths of a percent, ECMA-376 Part 1, 20.1.8.55 srcRect: 60% and 39.999% cut off leave 0.001%)
    expect(cropOf(60000, 39999)).toBeUndefined();
    expect(cropOf(25000, 25000)).toEqual({ l: 0.25, t: 0, r: 0.25, b: 0 });
  });
});
