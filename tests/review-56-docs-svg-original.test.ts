// @vitest-environment jsdom
//
// An SVG picture with Remove Background or Sharpen in a document saved as Word: Word is given a bitmap with the
// effect worked in and a bitmap of the original, and the SVG comes back when the file is opened here again.
import { describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { writeDocx } from '../src/io/docx-write';
import { readDocx } from '../src/io/docx-read';
import { newDocument, objectRun, runStyleOf, type DocText } from '../src/document/document';
import { rgbaToPng } from '../src/render/emf-read';
import * as images from '../src/render/images';
import { fromDataUrl } from '../src/render/images';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';

const svg = (r: number) => `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><circle cx="20" cy="10" r="${r}"/></svg>`)}`;
/** A bitmap told from others by its shade. */
const png = (v: number) => rgbaToPng(new Uint8Array(4 * 4 * 4).fill(v), 4, 4);
const text = (src: string) => new TextDecoder().decode(fromDataUrl(src).bytes);
const shade = (t: string) => 10 + Number(/ r="(\d+)"/.exec(t)![1]);
const deps = {
  picture: async () => null,
  svgToPng: async (t: string) => png(shade(t)),
  bakePicture: async (p: { src: string }) => png(100 + (p.src.startsWith('data:image/svg') ? shade(text(p.src)) : 0)),
};
type Pic = { kind: string; src: string; w: number; h: number; fx?: Record<string, unknown>; crop?: unknown };
const doc = (pics: Partial<Pic>[]): DocText => {
  const base = newDocument(), n = runStyleOf(base.styles.Normal);
  return { ...base, runs: pics.map((_, i) => objectRun(i + 1, n)), paras: [{}], objects: Object.fromEntries(pics.map((p, i) => [i + 1, { kind: 'picture', w: 40, h: 20, ...p }])) as never };
};
const save = async (t: DocText) => new Uint8Array(await writeDocx(t, deps as never));
const open = async (b: Uint8Array) => { const { doc: t } = await readDocx(b, {} as never) as unknown as { doc: DocText }; return { t, pics: t.runs.filter((r) => r.obj !== undefined).map((r) => t.objects[r.obj!] as unknown as Pic) }; };
/** The file with some of its parts changed. */
const changed = (b: Uint8Array, f: (parts: Record<string, Uint8Array>) => void) => { const z = unzipSync(b); f(z); return zipSync(z); };
const FX = { bg: { tol: 0.2 } };

describe('an SVG picture with its background removed, saved as Word', () => {
  it('is the SVG again after saving and opening twice, with its settings, size and crop', async () => {
    const crop = { l: 0.1, t: 0, r: 0.2, b: 0 };
    const first = doc([{ src: svg(5), fx: FX, crop }, { src: svg(6), fx: { sharpen: 0.5 } }, { src: svg(5), fx: FX }]);
    let t = first;
    for (const pass of ['first', 'second']) {
      const got = await open(await save(t));
      expect(got.pics.map((p) => text(p.src)), pass).toEqual([svg(5), svg(6), svg(5)].map(text));
      expect(got.pics.map((p) => p.src.slice(0, 18)), pass).toEqual(Array(3).fill('data:image/svg+xml'));
      expect(got.pics[0].fx, pass).toEqual(FX);
      expect(got.pics[1].fx, pass).toEqual({ sharpen: 0.5 });
      expect(got.pics.map((p) => [p.w, p.h]), pass).toEqual([[40, 20], [40, 20], [40, 20]]);
      expect(got.pics[0].crop, pass).toEqual(crop);
      t = got.t;
    }
  });

  it('keeps the SVG once however many pictures use it, and shows Word the bitmaps as before', async () => {
    const z = unzipSync(await save(doc([{ src: svg(5), fx: FX }, { src: svg(5), fx: FX }])));
    const model = strFromU8(z['customXml/item1.xml']);
    expect(model.split(svg(5)).length).toBe(2);
    expect(Object.keys(z).filter((k) => /media\//.test(k)).every((k) => k.endsWith('.png'))).toBe(true);
    // (an SVG with nothing worked in goes in as Word's own, not in our part)
    expect(strFromU8(unzipSync(await save(doc([{ src: svg(5) }])))['customXml/item1.xml'])).not.toContain('svg+xml');
  });

  /** An SVG padded with a comment to 27 million characters, 36 million as base64: one fits in the 64 million kept, two do not. */
  const big = (r: number) => `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><circle cx="20" cy="10" r="${r}"/><!--${'x'.repeat(27e6)}--></svg>`)}`;

  it('reads a picture file or an SVG original once, however many places show it', async () => {
    const encode = [vi.spyOn(images, 'dataUrl'), vi.spyOn(images, 'pictureDataUrl')];
    for (const pic of [{ src: svg(5), fx: FX }, { src: `data:image/png;base64,${btoa(String.fromCharCode(...png(9)))}` }]) {
      const file = await save(doc(Array(12).fill(pic)));
      encode.forEach((e) => e.mockClear());
      const got = await open(file);
      expect(new Set(got.pics.map((p) => p.src)).size).toBe(1);
      expect(got.pics.length).toBe(12);
      expect(encode.flatMap((e) => e.mock.calls).length).toBe(1);
    }
    encode.forEach((e) => e.mockRestore());
  });

  it('leaves the part of the file with our data small enough to open again, however large the SVGs', async () => {
    const file = await save(doc([{ src: big(5), fx: FX }, { src: big(6), fx: FX }]));
    expect(unzipSync(file, { filter: (f) => f.name === 'customXml/item1.xml' })['customXml/item1.xml'].length).toBeLessThan(70e6);
  }, 120_000);

  it('is kept for as many as fit: a file past that has the bitmap for the rest, and still opens', async () => {
    const a = big(5);
    const file = await save(doc([{ src: a, fx: FX }, { src: big(6), fx: FX }, { src: a, fx: FX }, { src: svg(7), fx: FX }]));
    const { pics } = await open(file);
    expect(pics.map((p) => p.src.slice(5, p.src.indexOf(';')))).toEqual(['image/svg+xml', 'image/png', 'image/svg+xml', 'image/svg+xml']);
    expect(pics[0].src === a && pics[2].src === a).toBe(true);
    // (the bitmap of the original, with its settings, as for any picture)
    expect(fromDataUrl(pics[1].src).bytes).toEqual(png(16));
    expect(pics.map((p) => p.fx)).toEqual(Array(4).fill(FX));
  }, 120_000);

  it('is used while one of the two bitmaps is as written, and not for another picture put in its place', async () => {
    const file = await save(doc([{ src: svg(5), fx: FX }]));
    const media = Object.keys(unzipSync(file)).filter((k) => /media\/.*\.png$/.test(k));
    expect(media).toHaveLength(2);
    const isSvg = async (b: Uint8Array) => (await open(b)).pics[0].src.startsWith('data:image/svg+xml');
    // (Word can store either afresh)
    for (const m of media) expect(await isSvg(changed(file, (z) => { z[m] = png(7); })), m).toBe(true);
    const other = await open(changed(file, (z) => { for (const m of media) z[m] = png(7); }));
    expect(other.pics[0].src).toMatch(/^data:image\/png/);
    // Change Picture in Word: another picture, with no layer
    const plain = await open(changed(file, (z) => { z['word/document.xml'] = strToU8(strFromU8(z['word/document.xml']).replace(/<a:extLst>.*?<\/a:extLst>/, '')); }));
    expect(plain.pics[0].src).toMatch(/^data:image\/png/);
    expect(plain.pics[0].fx).toBeUndefined();
  });

  it('comes back for a copy Word gave another name, and a damaged part of ours is no error', async () => {
    const file = await save(doc([{ src: svg(5), fx: FX }]));
    const edit = (part: string, from: string | RegExp, to: string) => changed(file, (z) => { const was = strFromU8(z[part]), now = was.replace(from, to); expect(now).not.toBe(was); z[part] = strToU8(now); });
    expect((await open(edit('word/document.xml', /name="Picture 1"/g, 'name="Picture 77"'))).pics[0].src).toMatch(/^data:image\/svg/);
    for (const bad of ['"src":5', '"same":1', '"same":{"toString":null,"valueOf":null}', '"src":"data:image/png;base64,AAAA"', '"src":"data:image/svg+xml;base64,%%"']) {
      expect((await open(edit('customXml/item1.xml', /&quot;src&quot;:&quot;data:image\/svg.*?&quot;/, bad.replace(/"/g, '&quot;')))).pics[0].src, bad).toMatch(/^data:image\/png/);
    }
  });
});

describe('a picture with effects worked in whose original Word stored as HD Photo', () => {
  /** The file as Word saves it: the original (the imgLayer's picture) turned into an HD Photo (.wdp) part, here `bytes`. */
  const asWord = (b: Uint8Array, bytes = new Uint8Array([0x49, 0x49, 0xbc, 0x01, 0x20, 0, 0, 0])) => changed(b, (z) => {
    const id = /imgLayer r:embed="([^"]+)"/.exec(strFromU8(z['word/document.xml']))![1];
    const rels = strFromU8(z['word/_rels/document.xml.rels']);
    const target = rels.match(/<Relationship [^>]*>/g)!.find((r) => r.includes(`Id="${id}"`))!;
    z['word/media/hdphoto1.wdp'] = bytes;
    z['word/_rels/document.xml.rels'] = strToU8(rels.replace(target, target.replace(/Target="[^"]*"/, 'Target="media/hdphoto1.wdp"')));
  });

  it('is shown as Word shows it, not left out', async () => {
    const src = `data:image/png;base64,${btoa(String.fromCharCode(...png(9)))}`;
    const { pics } = await open(asWord(await save(doc([{ src, fx: { ...FX, bright: 0.2 } }]))));
    expect(pics).toHaveLength(1);
    // (the bitmap with the background already out: that effect is not worked in again, the ones Word shows live stay)
    expect(fromDataUrl(pics[0].src).bytes).toEqual(png(100));
    expect(pics[0].fx).toEqual({ bright: 0.2 });
  });

  /** Brightness and contrast as Word 2010 and later write them: among the effects of the layer (MS-ODRAWXML, brightnessContrast), worked into the picture shown. */
  const LAYER_LIGHT = '<a14:imgEffect><a14:brightnessContrast bright="40000" contrast="30000"/></a14:imgEffect>';
  const lit = (b: Uint8Array) => changed(b, (z) => {
    const was = strFromU8(z['word/document.xml']), now = was.replace('</a14:imgLayer>', `${LAYER_LIGHT}</a14:imgLayer>`);
    expect(now).not.toBe(was);
    z['word/document.xml'] = strToU8(now);
  });

  it('does not have the brightness and contrast of the layer worked in twice; those of the picture itself stay', async () => {
    const src = `data:image/png;base64,${btoa(String.fromCharCode(...png(9)))}`;
    for (const [fx, left] of [[{ ...FX }, undefined], [{ ...FX, bright: 0.2 }, { bright: 0.2 }], [{ sharpen: 0.5, contrast: 0.1 }, { contrast: 0.1 }]] as const) {
      const file = lit(await save(doc([{ src, fx }])));
      const { t, pics } = await open(asWord(file));
      expect(fromDataUrl(pics[0].src).bytes).toEqual(png(100));
      expect(pics[0].fx).toEqual(left);
      // (nor after it is saved and opened again)
      expect((await open(await save(t))).pics[0].fx).toEqual(left);
      // with an original that can be shown, it is the original with all of them; where both change the light, which
      // one setting can't hold, it stays as Word shows it, with its own
      const whole = (await open(file)).pics[0];
      if (left) {
        expect(fromDataUrl(whole.src).bytes).toEqual(png(100));
        expect(whole.fx).toEqual(left);
        continue;
      }
      expect(fromDataUrl(whole.src).bytes).toEqual(png(9));
      expect(whole.fx).toMatchObject({ ...fx, bright: 0.4, contrast: 0.3, ...('bg' in fx ? { bg: FX.bg } : {}) });
    }
  });

  it('is the same in PowerPoint', async () => {
    const src = `data:image/png;base64,${btoa(String.fromCharCode(...png(9)))}`;
    const host = new Doc(), d = Deck.blank(host);
    d.attach();
    host.edit('Picture', () => host.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 300, y2: 200, src, px: { w: 4, h: 4 }, fx: { contrast: 0.1 } }));
    const file = new Uint8Array(await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, { picture: async () => null, svgToPng: async () => png(1) }));
    const pic = (layer: string) => {
      const z = unzipSync(file);
      const rels = 'ppt/slides/_rels/slide1.xml.rels', slide = 'ppt/slides/slide1.xml';
      z[`ppt/media/${layer}`] = layer.endsWith('.png') ? png(5) : new Uint8Array([0x49, 0x49, 0xbc, 0x01, 0x20, 0, 0, 0]);
      z[rels] = strToU8(strFromU8(z[rels]).replace('</Relationships>', `<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${layer}"/></Relationships>`));
      const was = strFromU8(z[slide]);
      const now = was.replace('<a:lum contrast="10000"/>', `<a:lum contrast="10000"/><a:extLst><a:ext uri="{BEBA8EAE-BF5A-486C-A8C5-ECC9F3942E4B}"><a14:imgProps xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main"><a14:imgLayer r:embed="rId99"><a14:imgEffect><a14:sharpenSoften amount="50000"/></a14:imgEffect>${LAYER_LIGHT}</a14:imgLayer></a14:imgProps></a:ext></a:extLst>`);
      expect(now).not.toBe(was);
      z[slide] = strToU8(now);
      return readPptx(zipSync(z)).slides[0].contents.shapes.find((s) => s.kind === 'picture')!;
    };
    const hd = pic('hdphoto1.wdp');
    expect(fromDataUrl(hd.src!).bytes).toEqual(png(9));
    expect(hd.fx).toEqual({ contrast: 0.1 });
    // (both change the contrast, which one setting can't hold: as PowerPoint shows it, though the original could be)
    const whole = pic('original.png');
    expect(fromDataUrl(whole.src!).bytes).toEqual(png(9));
    expect(whole.fx).toEqual({ contrast: 0.1 });
  });

  it('is still the SVG it was made from', async () => {
    const { pics } = await open(asWord(await save(doc([{ src: svg(5), fx: FX }]))));
    expect(text(pics[0].src)).toBe(text(svg(5)));
    expect(pics[0].fx).toEqual(FX);
  });
});
