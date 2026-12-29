// @vitest-environment jsdom
//
// Re-joining connectors to their shapes stays quick when PowerPoint holds many copies of one flipped
// group: each connector end is looked up, not compared with every copy and every group.
import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { gluePoint } from '../src/objects';

/** A slide with a box joined to a box by a line, as one group flipped left to right, `copies` times. */
async function copied(copies: number): Promise<Uint8Array> {
  const d = Deck.blank(new Doc());
  d.attach();
  const doc = d.docOf(0);
  doc.edit('Draw', () => {
    const a = doc.addShape({ kind: 'geo', geo: 'rect', x1: 100, y1: 100, x2: 160, y2: 140, color: '#000000' });
    const b = doc.addShape({ kind: 'geo', geo: 'rect', x1: 300, y1: 100, x2: 360, y2: 140, color: '#000000' });
    doc.addArrow({ headStyle: 'none', tail: gluePoint(a, 3), head: gluePoint(b, 1), from: { shape: a.id, port: 3 }, to: { shape: b.id, port: 1 } } as never);
  });
  const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, { async picture() { return null; }, async svgToPng() { return new Uint8Array(0); } });
  const files = unzipSync(bytes);
  const xml = strFromU8(files['ppt/slides/slide1.xml']);
  const from = xml.search(/<p:(sp|cxnSp)>/), to = xml.lastIndexOf('</p:spTree>');
  // (the line stands a little off the boxes' connection points, so it is looked for on every copy)
  const was = xml.slice(from, to), items = was.replace(/(<p:cxnSp>[\s\S]*?<a:off x="\d+" y=")(\d+)/, (_m, a: string, y: string) => a + (Number(y) + 500000));
  const group = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="900" name="G"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm flipH="1"><a:off x="0" y="0"/><a:ext cx="9000000" cy="6000000"/><a:chOff x="0" y="0"/><a:chExt cx="9000000" cy="6000000"/></a:xfrm></p:grpSpPr>${items}</p:grpSp>`;
  files['ppt/slides/slide1.xml'] = strToU8(xml.replace(was, () => group.repeat(copies)));
  return zipSync(files);
}

describe('many copies of one flipped group with a connector', () => {
  it('opens quickly, its lines joined', async () => {
    const bytes = await copied(1500);
    const t = performance.now();
    const got = readPptx(bytes).slides[0].contents;
    expect(performance.now() - t).toBeLessThan(12000);
    expect(got.shapes.length).toBeGreaterThan(0);
    expect(got.arrows.length).toBe(1500);
  }, 60_000);
});
