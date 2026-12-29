// @vitest-environment jsdom
//
// Changes made to a slide in PowerPoint that a save here used to lose or undo, and what was read wrong of one:
// a picture put in another's place, a connector's arrowheads turned round, a master's gradient made one color, a paragraph's
// own text settings, a line's width, two layouts alike but for their picture, and a video whose still can't be drawn.
// The decks are made here in code and changed as PowerPoint would write them (not made in PowerPoint).
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Arrow, type Contents } from '../src/model';
import { newPlate, type PlateData } from '../src/design/plates';
import { defaultMaster, WIDE, type Master } from '../src/deck/deck';
import { syncCamera } from '../src/deck/canvas';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { defaultView } from '../src/design/xray';
import { dataUrl } from '../src/render/images';

/** The start of a PNG of 40 by 30, all that is read of one here, with some bytes of its own. */
const png = (...own: number[]) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30, ...own]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return png(1); } };
type SlideData = DeckData['slides'][number];
const SLIDE = 'ppt/slides/slide1.xml', MASTER = 'ppt/slideMasters/slideMaster1.xml';

const save = (doc: Doc, more: Partial<SlideData> = {}, master: Master = defaultMaster(), o = opts) => writePptx({ size: { ...WIDE }, master, slides: [{ layout: 'blank', doc, notes: '', ...more }] }, o);
function edited(bytes: Uint8Array, change: (files: Record<string, Uint8Array>) => void): Uint8Array {
  const files = unzipSync(bytes);
  change(files);
  return zipSync(files);
}
const editXml = (bytes: Uint8Array, path: string, change: (xml: string) => string) => edited(bytes, (files) => {
  const was = strFromU8(files[path]), now = change(was);
  expect(now).not.toBe(was);
  files[path] = strToU8(now);
});
const shown = (bytes: Uint8Array): Contents => readPptx(bytes).slides[0].contents;
const made = (draw: (d: Doc) => void) => { const d = new Doc(); d.bulk(() => draw(d)); return d; };

const CRYSTAL = (() => {
  const u = [0.02, 0.02, 0.02, 0, 0, 0], at = (label: string, el: string, x: number) => ({ label, el, xyz: [x, 0, 0], u, mol: 0 });
  return { name: 'Example', atoms: [at('C1', 'C', 0), at('O1', 'O', 1.4)], bonds: [[0, 1]], view: defaultView() } as unknown as PlateData['crystal'];
})();

describe('a picture changed in PowerPoint', () => {
  const crystal = () => made((d) => d.addShape({ kind: 'picture', x1: 50, y1: 50, x2: 150, y2: 125, src: dataUrl(png(7), 'image/png'), px: { w: 40, h: 30 }, plate: { ...newPlate('crystal', 14.4), w: 100, h: 75, crystal: CRYSTAL } }));
  it('is shown in place of the crystal structure it was put over', async () => {
    const bytes = await save(crystal());
    expect(shown(bytes).shapes[0].plate?.kind).toBe('crystal');
    const other = shown(edited(bytes, (files) => { for (const p of Object.keys(files)) if (/^ppt\/media\/.*png$/.test(p)) files[p] = png(9, 9); })).shapes[0];
    expect(other.plate).toBeUndefined();
    expect(other.src).toBe(dataUrl(png(9, 9), 'image/png'));
  });

  it('counts as a change to a canvas slide', async () => {
    const keys = [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: WIDE.w, y: 0, zoom: 1 }];
    const doc = made((d) => d.addShape({ kind: 'picture', x1: 50, y1: 50, x2: 150, y2: 125, src: dataUrl(png(7), 'image/png'), px: { w: 40, h: 30 } }));
    const bytes = await save(doc, { canvas: { keys }, anims: syncCamera([], keys) });
    expect(readPptx(bytes).canvasEdited).toBeUndefined();
    const now = edited(bytes, (files) => { for (const p of Object.keys(files)) if (/^ppt\/media\/.*png$/.test(p)) files[p] = png(9, 9); });
    expect(readPptx(now, { edited: 'slides' }).canvasEdited).toBe(1);
  });
});

describe('a connector saved here', () => {
  const ARROW: Omit<Arrow, 'id'> = { tail: { x: 50, y: 300 }, head: { x: 200, y: 360 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, connector: true } as Omit<Arrow, 'id'>;
  const saved = (more: Partial<Arrow> = {}) => save(made((d) => {
    const a = d.addShape({ kind: 'rect', x1: 20, y1: 280, x2: 50, y2: 320 }), b = d.addShape({ kind: 'rect', x1: 200, y1: 340, x2: 240, y2: 380 });
    d.addArrow({ ...ARROW, from: { shape: a.id, site: 3 }, to: { shape: b.id, site: 1 }, ...more } as Omit<Arrow, 'id'>);
  }));
  it('has its arrowheads where PowerPoint put them', async () => {
    const bytes = await saved();
    expect(strFromU8(unzipSync(bytes)[SLIDE])).toContain('<a:tailEnd type="triangle"/>');
    expect(shown(editXml(bytes, SLIDE, (x) => x.replace('<a:tailEnd type="triangle"/>', '<a:headEnd type="triangle"/>'))).arrows[0]).toMatchObject({ headStyle: 'none', tailStyle: 'full', headType: 'solid' });
    expect(shown(editXml(bytes, SLIDE, (x) => x.replace('<a:tailEnd type="triangle"/>', ''))).arrows[0]).toMatchObject({ headStyle: 'none', tailStyle: 'none' });
    expect(shown(editXml(bytes, SLIDE, (x) => x.replace('<a:tailEnd type="triangle"/>', '<a:tailEnd type="arrow"/>'))).arrows[0]).toMatchObject({ headStyle: 'full', headType: 'angle' });
  });
  it('keeps a half head when only its color was changed there', async () => {
    const bytes = await saved({ headStyle: 'halfLeft' });
    const back = shown(editXml(bytes, SLIDE, (x) => x.replace(/(<p:cxnSp>.*?<a:srgbClr val=")000000/s, '$1FF0000'))).arrows[0];
    expect(back).toMatchObject({ headStyle: 'halfLeft', color: '#ff0000' });
  });
});

describe('a master with a gradient made one color in PowerPoint', () => {
  const fill = { kind: 'gradient' as const, shape: 'linear' as const, angle: 90, stops: [{ pos: 0, color: '#ffffff' }, { pos: 1, color: '#2f5d8a' }] };
  const plain = (xml: string) => xml.replace(/<p:bg>.*?<\/p:bg>/s, '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFE699"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>');
  it('has that color', async () => {
    const bytes = await save(new Doc(), {}, { ...defaultMaster(), fill });
    expect(readPptx(bytes).master.fill?.kind).toBe('gradient');
    const m = readPptx(editXml(bytes, MASTER, plain)).master;
    expect(m.fill).toBeUndefined();
    expect(m.background.toLowerCase()).toBe('#ffe699');
  });
  it('and so has its title slide', async () => {
    const bytes = await save(new Doc(), { layout: 'title' }, { ...defaultMaster(), titleSlide: { background: '#1f3864', titleColor: '#ffffff', textColor: '#ffffff', fill } });
    const layout = Object.entries(unzipSync(bytes)).find(([p, b]) => /slideLayouts\/slideLayout\d+\.xml$/.test(p) && strFromU8(b).includes('<p:bg>'))![0];
    expect(readPptx(bytes).master.titleSlide?.fill?.kind).toBe('gradient');
    const ts = readPptx(editXml(bytes, layout, plain)).master.titleSlide!;
    expect(ts.fill).toBeUndefined();
    expect(ts.background.toLowerCase()).toBe('#ffe699');
  });
});

/** A slide from another program: one shape of these PowerPoint shapes' XML, none of it saved here. */
async function slideOf(shapes: string): Promise<Contents> {
  const bytes = await save(new Doc());
  return shown(edited(bytes, (files) => {
    files[SLIDE] = strToU8(strFromU8(files[SLIDE]).replace(/<p:custDataLst>.*?<\/p:custDataLst>/s, '').replace('</p:spTree>', `${shapes}</p:spTree>`));
  }));
}

describe('a slide of another program', () => {
  it('has the text settings a paragraph has for its own text, under its runs\'', async () => {
    const c = await slideOf('<p:sp><p:nvSpPr><p:cNvPr id="9" name="Text"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2540000" cy="1270000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>'
      + '<a:p><a:pPr><a:defRPr sz="3200" b="1" baseline="30000"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill><a:latin typeface="Georgia"/></a:defRPr></a:pPr><a:r><a:rPr lang="en-US"/><a:t>2+</a:t></a:r><a:r><a:rPr lang="en-US" sz="1200" b="0" baseline="0"/><a:t>own</a:t></a:r></a:p>'
      + '<a:p><a:r><a:rPr lang="en-US"/><a:t>next</a:t></a:r></a:p></p:txBody></p:sp>');
    const runs = c.captions[0].runs, of = (t: string) => runs.find((r) => r.text.includes(t))!;
    expect(of('2+')).toMatchObject({ size: 32, bold: true, sup: true, color: '#c00000', font: 'Georgia' });
    expect(of('own')).toMatchObject({ size: 12, color: '#c00000' });
    expect(of('own').bold).toBeFalsy();
    expect(of('own').sup).toBeFalsy();
    expect(of('next').bold).toBeFalsy();
    expect(of('next').sup).toBeFalsy();
  });

  it('keeps the width of a plain line', async () => {
    for (const w of [3, 6, 0.25, 0]) {
      const c = await slideOf(`<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="9" name="Line"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1270000" cy="0"/></a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="${w * 12700}"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></p:spPr></p:cxnSp>`);
      const d = new Doc();
      d.style = { ...defaultMaster().drawing };
      d.restoreContents(c);
      // (one of no width is PowerPoint's thinnest line, not one that can't be seen)
      expect(strFromU8(unzipSync(await save(d))[SLIDE]), `${w} pt`).toContain(`<a:ln w="${(w || 0.25) * 12700}"`);
    }
  });

  it.each([['their picture', 1, 0], ['a large picture used a hundred times', 100, 5e6], ['hundreds of pictures as long as each other', 300, 13_000]])('has each of two layouts alike but for %s', async (_what, uses, size) => {
    const each = size === 13_000;
    const art = (n: number) => { const b = new Uint8Array(34 + size); b.set(png(n)); return b; };
    const bytes = await save(new Doc(), { layout: 'title-content' });
    const files = unzipSync(bytes);
    // (as a template of another program: nothing in it saved here)
    for (const p of Object.keys(files)) if (/\.(xml|rels)$/.test(p)) files[p] = strToU8(strFromU8(files[p]).replace(/<p:custDataLst>.*?<\/p:custDataLst>/gs, ''));
    const rel = 'ppt/slides/_rels/slide1.xml.rels', layout = /slideLayouts\/(slideLayout\d+\.xml)/.exec(strFromU8(files[rel]))![1];
    const L = `ppt/slideLayouts/${layout}`, LR = `ppt/slideLayouts/_rels/${layout}.rels`, xml = strFromU8(files[L]), rels = strFromU8(files[LR]);
    const pic = '<p:pic><p:nvPicPr><p:cNvPr id="90" name="Art"/><p:cNvPicPr/><p:nvPr userDrawn="1"/></p:nvPicPr><p:blipFill><a:blip r:embed="rId90"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1270000" cy="952500"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
    const put = (name: string, bytesOf: Uint8Array, media: string) => {
      // (each a picture of its own, told apart in its middle)
      const more = each ? Array.from({ length: uses }, (_, i) => { const b = bytesOf.slice(); new DataView(b.buffer).setUint32(6000, i + 1); b.fill(1 + (i % 251), 6100, 7000); return b; }) : [];
      more.forEach((b, i) => { files[`ppt/media/x${i}-${media}`] = b; });
      files[`ppt/slideLayouts/${name}`] = strToU8(xml.replace('</p:spTree>', `${each ? more.map((_, i) => pic.replace('rId90', `rIdx${i}`)).join('') : pic.repeat(uses)}</p:spTree>`));
      files[`ppt/slideLayouts/_rels/${name}.rels`] = strToU8(rels.replace('</Relationships>', `<Relationship Id="rId90" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${media}"/>${more.map((_, i) => `<Relationship Id="rIdx${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/x${i}-${media}"/>`).join('')}</Relationships>`));
      files[`ppt/media/${media}`] = bytesOf;
    };
    put(layout, art(11), 'art1.png');
    put('slideLayout77.xml', art(22), 'art2.png');
    const M = MASTER, MR = 'ppt/slideMasters/_rels/slideMaster1.xml.rels';
    files[M] = strToU8(strFromU8(files[M]).replace('</p:sldLayoutIdLst>', '<p:sldLayoutId id="2147489999" r:id="rId977"/></p:sldLayoutIdLst>'));
    files[MR] = strToU8(strFromU8(files[MR]).replace('</Relationships>', '<Relationship Id="rId977" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout77.xml"/></Relationships>'));
    const CT = '[Content_Types].xml';
    files[CT] = strToU8(strFromU8(files[CT]).replace('</Types>', '<Override PartName="/ppt/slideLayouts/slideLayout77.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/></Types>').replace(/<Types([^>]*)>/, (m) => (strFromU8(files[CT]).includes('Extension="png"') ? m : `${m}<Default Extension="png" ContentType="image/png"/>`)));
    // a second slide, of the second layout
    files['ppt/slides/slide2.xml'] = files[SLIDE];
    files['ppt/slides/_rels/slide2.xml.rels'] = strToU8(strFromU8(files[rel]).replace(layout, 'slideLayout77.xml'));
    files[CT] = strToU8(strFromU8(files[CT]).replace('</Types>', '<Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>'));
    const P = 'ppt/presentation.xml', PR = 'ppt/_rels/presentation.xml.rels';
    files[P] = strToU8(strFromU8(files[P]).replace('</p:sldIdLst>', '<p:sldId id="999" r:id="rId978"/></p:sldIdLst>'));
    files[PR] = strToU8(strFromU8(files[PR]).replace('</Relationships>', '<Relationship Id="rId978" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/></Relationships>'));
    const got = readPptx(zipSync(files));
    if (each) { expect(got.slides[0].layout).not.toBe(got.slides[1].layout); return; }
    const kept = got.slides.map((x) => got.master.art?.layouts?.[x.layout]?.rels.map((r) => r.data) ?? []);
    expect(kept.map((x) => x.length > 0)).toEqual([true, true]);
    [11, 22].forEach((n, i) => { const want = dataUrl(art(n), 'image/png'); expect(kept[i].every((x) => x === want)).toBe(true); });
  }, 60_000);
});

describe('a video whose still picture can\'t be drawn', () => {
  it('is saved, with a gray still, and comes back with its own', async () => {
    const svg = dataUrl(strToU8('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"/>'), 'image/svg+xml');
    const video = { src: dataUrl(new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 1, 2, 3]), 'video/mp4') };
    const doc = made((d) => d.addShape({ kind: 'picture', x1: 50, y1: 50, x2: 150, y2: 125, src: svg, px: { w: 40, h: 30 }, video } as never));
    const bytes = await save(doc, {}, defaultMaster(), { ...opts, async svgToPng() { throw new Error('no canvas'); } });
    const files = Object.keys(unzipSync(bytes));
    expect(files.some((p) => /ppt\/media\/.*\.mp4$/.test(p))).toBe(true);
    const back = shown(bytes).shapes[0];
    expect(back.video?.src).toBe(video.src);
    expect(back.src).toBe(svg);
  });
});
