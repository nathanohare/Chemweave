// @vitest-environment jsdom
//
// An SVG picture with Remove Background or Sharpen in a document saved as Word: Word is given a bitmap with the
// effect worked in and a bitmap of the original, and the SVG comes back when the file is opened here again.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { writeDocx } from '../src/io/docx-write';
import { readDocx } from '../src/io/docx-read';
import { newDocument, objectRun, runStyleOf, type DocText } from '../src/document/document';
import { rgbaToPng } from '../src/render/emf-read';
import { fromDataUrl } from '../src/render/images';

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
    for (const bad of ['"src":5', '"same":1', '"src":"data:image/png;base64,AAAA"', '"src":"data:image/svg+xml;base64,%%"']) {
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

  it('is still the SVG it was made from', async () => {
    const { pics } = await open(asWord(await save(doc([{ src: svg(5), fx: FX }]))));
    expect(text(pics[0].src)).toBe(text(svg(5)));
    expect(pics[0].fx).toEqual(FX);
  });
});
