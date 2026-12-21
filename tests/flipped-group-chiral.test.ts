// @vitest-environment jsdom
//
// A structure in a PowerPoint group flipped left to right (an a:xfrm's flipH, ECMA-376 Part 1
// §20.1.7.6) is shown mirrored, wedges included: where it is chiral, the other enantiomer. It
// comes in as the slide shows it, with a note (coordinators #393, the maintainer's choice).

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const opts: PptxOptions = {
  async picture(doc) {
    const pts = [...doc.atoms.values()];
    if (!pts.length) return null;
    const xs = pts.map((a) => a.x), ys = pts.map((a) => a.y);
    return { svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', png: PNG, box: { x1: Math.min(...xs) - 5, y1: Math.min(...ys) - 5, x2: Math.max(...xs) + 5, y2: Math.max(...ys) + 5 } };
  },
  async svgToPng() { return PNG; },
};

type Flip = 'flipH' | 'flipV' | 'both' | null;
const attrsOf = (f: Flip) => (f === 'both' ? ' flipH="1" flipV="1"' : f ? ` ${f}="1"` : '');

/**
 * A slide with butan-2-ol's skeleton (C2's OH wedged, or plain), its picture flipped as `pic`
 * asks, in groups flipped as `groups` asks (outermost first; none: not in a group).
 */
async function deck(wedge: boolean, groups: Flip[], pic: Flip = null): Promise<string[]> {
  const d = Deck.blank(new Doc());
  d.attach();
  const doc = d.docOf(0);
  doc.edit('Draw', () => {
    const L = doc.style.bondLength;
    const c = [0, 1, 2, 3].map((k) => doc.addAtom(200 + k * L * 0.87, 200 + (k % 2) * L * 0.5, 6).id);
    for (let k = 0; k < 3; k++) doc.addBond(c[k], c[k + 1], 1);
    const o = doc.addAtom(200 + L * 0.87, 200 + L * 1.5, 8, { label: 'OH' }).id;
    doc.addBond(c[1], o, 1, wedge ? 'wedge' : 'solid');
  });
  const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, opts);
  const files = unzipSync(bytes);
  let xml = strFromU8(files['ppt/slides/slide1.xml']);
  // (the structure's picture flipped as asked, put in groups flipped as asked, each the picture's own size)
  const was = xml.match(/<p:pic>[^]*?<\/p:pic>/)![0];
  const [, x, y] = was.match(/<a:off x="(\d+)" y="(\d+)"\/>/)!;
  const [, cx, cy] = was.match(/<a:ext cx="(\d+)" cy="(\d+)"\/>/)!;
  let out = was.replace(/<a:xfrm(?=[ >])/, `<a:xfrm${attrsOf(pic)}`);
  const box = `<a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/>`;
  [...groups].reverse().forEach((f, i) => {
    out = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${90 + i}" name="Group ${i + 1}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm${attrsOf(f)}>${box}<a:chOff x="${x}" y="${y}"/><a:chExt cx="${cx}" cy="${cy}"/></a:xfrm></p:grpSpPr>${out}</p:grpSp>`;
  });
  xml = xml.replace(was, out);
  files['ppt/slides/slide1.xml'] = strToU8(xml);
  return readPptx(zipSync(files)).warnings;
}
const said = (w: string[]) => w.some((x) => /other enantiomer/.test(x));

describe('a wedged structure in a flipped PowerPoint group', () => {
  it('comes in with a note when flipped one way', async () => {
    expect(said(await deck(true, ['flipH']))).toBe(true);
    expect(said(await deck(true, ['flipV']))).toBe(true);
  });
  it('comes in with no note when flipped both ways (a half turn), not flipped, or with no wedge', async () => {
    expect(said(await deck(true, ['both']))).toBe(false);
    expect(said(await deck(true, [null]))).toBe(false);
    expect(said(await deck(false, ['flipH']))).toBe(false);
  });
  it('takes every flip from the picture up together: a picture flipped on its own is noted, two flips one way are not (review)', async () => {
    expect(said(await deck(true, [], 'flipH'))).toBe(true);
    expect(said(await deck(true, [null], 'flipV'))).toBe(true);
    // flipped left to right twice: as drawn; left to right and upside down: a half turn
    expect(said(await deck(true, ['flipH', 'flipH']))).toBe(false);
    expect(said(await deck(true, ['flipH', 'flipV']))).toBe(false);
    expect(said(await deck(true, ['flipH'], 'flipH'))).toBe(false);
    // three one-way flips: mirrored
    expect(said(await deck(true, ['flipH', 'flipV'], 'flipH'))).toBe(true);
  });
});

describe('a wedged structure in groups nested more than 32 deep (outside review)', () => {
  // (groups past 32 levels are read into the group round them, their flips not applied: one flipped
  // there mirrors the structure on the slide but not here, which is said so)
  const groups = (flipped: number[]): Flip[] => Array.from({ length: 40 }, (_, i) => (flipped.includes(i) ? 'flipH' : null));
  it('is said to be the other enantiomer when a deeper group is flipped one way', async () => {
    expect(said(await deck(true, groups([36])))).toBe(true);
  });
  it('is not when the deeper groups flip it back, or none is flipped, or it has no wedge', async () => {
    expect(said(await deck(true, groups([35, 38])))).toBe(false);
    expect(said(await deck(true, groups([])))).toBe(false);
    expect(said(await deck(false, groups([36])))).toBe(false);
  });
});
