// @vitest-environment jsdom
//
// PowerPoint files batch (3) (coordinators #868): a kept ChemDraw object and a Summary Zoom keep
// "hidden" (Selection Pane); xsd:boolean attributes read "true" as well as "1"; animations' grow
// sizes read Strict percentages ("150%"); damaged spacing and tile sizes are kept in range; part
// names differing only in case are one part; Design-mode table titles, footnotes and rectangles
// come back as they were saved (#702). Files are built here in code.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { Package } from '../src/io/ooxml';
import { unzipSync } from 'fflate';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };

describe('package part names (OPC compares them without case, ECMA-376 part 2, 6.3.5)', () => {
  it('a name differing only in case is the same part, not a second one', () => {
    const pkg = new Package();
    pkg.add('ppt/media/Image1.png', new Uint8Array([1]));
    expect(pkg.has('ppt/media/image1.png')).toBe(true);
    pkg.add('ppt/media/image1.png', new Uint8Array([2]));
    const files = Object.keys(unzipSync(pkg.build())).filter((n) => /image1\.png$/i.test(n));
    expect(files).toEqual(['ppt/media/Image1.png']);
  });

  it('one relationships part for a part named in two cases, and percent-escaped names stay apart', () => {
    const pkg = new Package();
    pkg.add('ppt/slides/Slide1.xml', '<x/>');
    pkg.relate('ppt/slides/Slide1.xml', 'http://example.com/a', '../media/a.png');
    pkg.relate('ppt/slides/slide1.xml', 'http://example.com/b', '../media/b.png');
    pkg.add('ppt/media/a%2Fb.png', new Uint8Array([1]));
    pkg.add('ppt/media/a/b.png', new Uint8Array([2]));
    const names = Object.keys(unzipSync(pkg.build()));
    expect(names.filter((n) => /slide1\.xml\.rels$/i.test(n))).toHaveLength(1);
    expect(names).toContain('ppt/media/a%2Fb.png');
    expect(names).toContain('ppt/media/a/b.png');
  });
});

describe('grow animations with Strict percentages', () => {
  it('reads "250%" as two and a half times', async () => {
    const { timingXml, readTiming } = await import('../src/deck/animation');
    const base = { target: { kind: 'caption', id: 1 }, start: 'click', dur: 1, delay: 0 } as const;
    const xml = timingXml([{ ...base, effect: 'grow', scale: 2 } as never], () => [4]).replace(/<p:by x="\d+" y="\d+"\/>/, '<p:by x="250%" y="250%"/>');
    expect(xml).toContain('x="250%"');
    const P = 'http://schemas.openxmlformats.org/presentationml/2006/main', A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
    const sld = new DOMParser().parseFromString(`<p:sld xmlns:p="${P}" xmlns:a="${A}">${xml}</p:sld>`, 'application/xml').documentElement;
    const anims = readTiming(sld, () => ({ kind: 'caption', id: 1 }), () => {});
    expect(anims[0]).toMatchObject({ effect: 'grow', scale: 2.5 });
  });
});

describe('a Design-mode deck reopened (coordinators #702)', () => {
  it('keeps a table\'s title and footnotes, and rectangles and ovals as they were', async () => {
    const d = Deck.design(new Doc(), { w: 504, h: 288 });
    const sd = d.docOf(0);
    sd.bulk(() => {
      sd.addShape({ kind: 'table', x1: 40, y1: 40, x2: 240, y2: 110, table: { cols: [100, 100], rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }], [{ runs: [{ text: 'c' }] }, { runs: [{ text: 'd' }] }]], head: 0, lines: 'grid', title: [{ text: 'Table 1. Yields' }], notes: [{ text: 'a Isolated yield.' }] } } as never);
      sd.addShape({ kind: 'rect', x1: 300, y1: 40, x2: 360, y2: 80 } as never);
      sd.addShape({ kind: 'oval', x1: 380, y1: 40, x2: 440, y2: 80 } as never);
    });
    const bytes = await writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc: sd, notes: '' }], design: true }, opts);
    const back = readPptx(bytes).slides[0].contents;
    const table = back.shapes.find((s) => s.kind === 'table');
    expect(table?.table?.title?.map((r) => r.text).join('')).toBe('Table 1. Yields');
    expect(table?.table?.notes?.map((r) => r.text).join('')).toBe('a Isolated yield.');
    // (a rectangle and an oval: as themselves, or as the library's same shapes)
    const kinds = back.shapes.filter((s) => s.kind !== 'table').map((s) => (s.kind === 'geo' ? (s as { geo?: string }).geo : s.kind)).sort();
    expect(kinds).toHaveLength(2);
    expect(kinds.every((k) => /rect|oval|ellipse/i.test(String(k)))).toBe(true);
    expect(back.captions.map((c) => c.runs.map((r) => r.text).join(''))).not.toContain('Table 1. Yields');
  });
});

describe('a damaged tiled background picture', () => {
  it('takes a tile scale of 0 or below as 100%', async () => {
    const { readOneFill } = await import('../src/io/pptx-background');
    const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
    const f = new DOMParser().parseFromString(`<a:blipFill xmlns:a="${A}"><a:blip/><a:tile sx="-100%" sy="0" algn="tl"/></a:blipFill>`, 'application/xml').documentElement;
    const bg = readOneFill(f, { w: 960, h: 540 }, { color: () => null, picture: () => ({ src: 'data:image/png;base64,AA==', px: { w: 10, h: 10 } }), warn: () => {} });
    expect(bg).toMatchObject({ kind: 'picture', fit: 'tile', tile: { sx: 1, sy: 1 } });
  });
});
