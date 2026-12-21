// @vitest-environment jsdom
//
// Ink drawn on a slide, saved to PowerPoint and read back.
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { inkShape, isInk } from '../src/design/ink';
import { readPptx } from '../src/io/pptx-read';
import { writePptx } from '../src/io/pptx-write';
import { pictureEmf, pictureSvg, recordPicture } from '../src/render/picture';

describe('ink in a PowerPoint file', () => {
  it('comes back the same, and PowerPoint gets a round-ended line with the color, thickness and transparency', async () => {
    const doc = new Doc();
    const s = doc.edit('Ink', () => doc.addShape(inkShape({ tool: 'highlighter', color: '#ffeb3b', width: 12, pts: [{ x: 100, y: 100 }, { x: 120, y: 140 }, { x: 140, y: 100 }] })!));
    const d = new Deck(new Doc());
    d.load([d.makeSlide('blank', doc.contents())], d.size, d.master);
    const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((x, i) => ({ layout: x.layout, doc: d.docOf(i), notes: x.notes })) }, { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } });
    const xml = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']);
    expect(xml).toContain('<a:custGeom>');
    expect(xml).toContain(`<a:ln w="${12 * 12700}" cap="rnd">`);
    expect(xml).toMatch(/<a:srgbClr val="FFEB3B"><a:alpha val="50000"\/>/i);
    const back = new Doc();
    back.restoreContents(readPptx(bytes).slides[0].contents);
    const got = [...back.shapes.values()].filter(isInk);
    expect(got.map((g) => [g.geo, g.fillColor, g.transparency])).toEqual([[s.geo, s.fillColor, s.transparency]]);
  });
});

describe('ink in pictures', () => {
  it('is one see-through line with round ends as wide as the pen in SVG, and an EMF is made of it', () => {
    const doc = new Doc();
    doc.edit('Ink', () => { doc.addShape(inkShape({ tool: 'highlighter', color: '#ffeb3b', width: 12, pts: [{ x: 100, y: 100 }, { x: 120, y: 140 }, { x: 140, y: 100 }] })!); });
    const p = recordPicture(doc);
    const svg = pictureSvg(p);
    expect(svg).toMatch(/stroke="#ffeb3b"/i);
    expect(svg).toMatch(/stroke-opacity="0?\.5"/);
    expect(svg).toMatch(/stroke-width="12"/);
    expect(svg).toMatch(/stroke-linecap="round"/);
    expect(pictureEmf(p).length).toBeGreaterThan(200);
  });
});
